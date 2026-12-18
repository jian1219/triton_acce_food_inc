-- QR sign-in codes (20261218380000_employee_qr_login) now last a few hours (2 by default) and can be
-- scanned any number of times until then, e.g. on a phone and again after reinstalling the app.
-- A new code for the same account still cancels the old one, and Super Admin can cancel a code.
--
-- Because a code can now be used at the same moment on two phones, the employee's real password is
-- kept in its own row per account (set once, cleared when put back) instead of on the code: a
-- second sign-in never saves the first one's one-time password as the "real" one.

alter table public.employee_login_code add column if not exists use_count integer not null default 0;
alter table public.employee_login_code add column if not exists last_used_at timestamptz;
update public.employee_login_code set use_count = 1, last_used_at = used_at where used_at is not null and use_count = 0;

-- Codes printed under the old rules become reusable, so they get the new short life too.
update public.employee_login_code
set expires_at = least(expires_at, now() + interval '2 hours')
where used_at is null and revoked_at is null and expires_at > now();

create table if not exists public.employee_login_password_hold (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  saved_password_hash text not null,
  since timestamptz not null default now()
);
alter table public.employee_login_password_hold enable row level security;
revoke all on public.employee_login_password_hold from public, anon, authenticated;

-- Anything still waiting to be put back under the old design moves to the hold.
insert into public.employee_login_password_hold (auth_user_id, saved_password_hash, since)
select distinct on (auth_user_id) auth_user_id, saved_password_hash, used_at
from public.employee_login_code
where saved_password_hash is not null and restored_at is null
order by auth_user_id, used_at
on conflict do nothing;
update public.employee_login_code set saved_password_hash = null, restored_at = now()
where saved_password_hash is not null and restored_at is null;

drop function if exists public.sa_create_login_codes(uuid[], integer);
drop function if exists public.sa_list_login_codes();

-- Super Admin: make a code for each employee account, valid p_valid_minutes (15 minutes to 24 hours).
create function public.sa_create_login_codes(p_user_ids uuid[], p_valid_minutes integer default 120)
returns table (auth_user_id uuid, code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_code text;
  v_expires timestamptz;
begin
  perform private.require_super_admin();
  if p_user_ids is null or cardinality(p_user_ids) = 0 then
    raise exception 'Choose at least one employee' using errcode = '22023';
  end if;
  if cardinality(p_user_ids) > 500 then
    raise exception 'Make codes for at most 500 employees at a time' using errcode = '22023';
  end if;
  if p_valid_minutes is null or p_valid_minutes < 15 or p_valid_minutes > 1440 then
    raise exception 'Codes can be valid for 15 minutes to 24 hours' using errcode = '22023';
  end if;
  v_expires := now() + make_interval(mins => p_valid_minutes);

  for v_user in
    select * from public.app_user where public.app_user.auth_user_id = any (p_user_ids)
  loop
    if v_user.role <> 'employee' then
      raise exception '% is not an employee app account', v_user.full_name using errcode = '22023';
    end if;
    if not v_user.is_active then
      raise exception '% is disabled. Enable the account first.', v_user.full_name using errcode = '22023';
    end if;

    -- A new code cancels this account's older ones that still work.
    update public.employee_login_code as old
    set revoked_at = now()
    where old.auth_user_id = v_user.auth_user_id and old.revoked_at is null and old.expires_at > now();

    v_code := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
    insert into public.employee_login_code (code_hash, auth_user_id, created_by, expires_at)
    values (extensions.digest(v_code, 'sha256'), v_user.auth_user_id, auth.uid(), v_expires);

    perform private.audit('login_code_created', v_user.auth_user_id, v_user.email,
      jsonb_build_object('valid_minutes', p_valid_minutes));

    auth_user_id := v_user.auth_user_id;
    code := v_code;
    expires_at := v_expires;
    return next;
  end loop;
end;
$$;

-- Super Admin: the latest code of each employee account.
create function public.sa_list_login_codes()
returns table (
  auth_user_id uuid, created_at timestamptz, expires_at timestamptz, revoked_at timestamptz,
  use_count integer, last_used_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select distinct on (c.auth_user_id) c.auth_user_id, c.created_at, c.expires_at, c.revoked_at, c.use_count, c.last_used_at
  from public.employee_login_code as c
  order by c.auth_user_id, c.created_at desc;
end;
$$;

-- Super Admin: cancel an account's codes that still work (a lost printout).
create or replace function public.sa_revoke_login_codes(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_email text;
begin
  perform private.require_super_admin();
  update public.employee_login_code
  set revoked_at = now()
  where auth_user_id = p_user and revoked_at is null and expires_at > now();
  get diagnostics v_count = row_count;
  select email into v_email from public.app_user where auth_user_id = p_user;
  perform private.audit('login_code_revoked', p_user, v_email, jsonb_build_object('codes', v_count));
  return v_count;
end;
$$;

-- Anyone holding a code: whose it is and whether it still works.
create or replace function public.qr_login_peek(p_code text)
returns table (status text, full_name text, branch_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code public.employee_login_code;
  v_user public.app_user;
begin
  select * into v_code from public.employee_login_code
  where code_hash = extensions.digest(coalesce(p_code, ''), 'sha256');
  if not found then
    status := 'invalid';
    return next;
    return;
  end if;
  select * into v_user from public.app_user where public.app_user.auth_user_id = v_code.auth_user_id;
  status := case
    when v_code.revoked_at is not null then 'replaced'
    when v_code.expires_at <= now() then 'expired'
    when v_user.auth_user_id is null or not v_user.is_active then 'disabled'
    else 'ok' end;
  full_name := case when status = 'ok' then v_user.full_name end;
  branch_name := case when status = 'ok' then (select b.name from public.branch as b
    join public.employee as e on e.branch_id = b.id where e.id = v_user.employee_id) end;
  return next;
end;
$$;

-- Signs in with a code (any number of times until it expires): returns the account's email and a
-- one-time password. The real password is kept in the hold until qr_login_finish puts it back.
create or replace function public.qr_login_redeem(p_code text)
returns table (email text, one_time_password text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code public.employee_login_code;
  v_user public.app_user;
  v_password text;
begin
  select * into v_code from public.employee_login_code
  where code_hash = extensions.digest(coalesce(p_code, ''), 'sha256')
  for update;
  if not found then
    raise exception 'This QR code is not valid' using errcode = '22023';
  end if;
  if v_code.revoked_at is not null then
    raise exception 'This QR code was replaced or cancelled. Ask the Super Admin for a new one.' using errcode = '22023';
  end if;
  if v_code.expires_at <= now() then
    raise exception 'This QR code has expired. Ask the Super Admin for a new one.' using errcode = '22023';
  end if;

  select * into v_user from public.app_user where public.app_user.auth_user_id = v_code.auth_user_id;
  if not found or not v_user.is_active or v_user.role <> 'employee' then
    raise exception 'This account cannot sign in. Ask the Super Admin.' using errcode = '22023';
  end if;

  -- Keep the real password once; a sign-in already in progress keeps the one it saved.
  insert into public.employee_login_password_hold (auth_user_id, saved_password_hash)
  select u.id, u.encrypted_password from auth.users as u where u.id = v_code.auth_user_id
  on conflict (auth_user_id) do nothing;

  v_password := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', 'xyz') || '9a';
  update auth.users
  set encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf')), updated_at = now()
  where id = v_code.auth_user_id;

  update public.employee_login_code
  set use_count = use_count + 1, last_used_at = now(), used_at = coalesce(used_at, now())
  where id = v_code.id;

  perform private.audit('login_code_used', v_code.auth_user_id, v_user.email,
    jsonb_build_object('use', v_code.use_count + 1));

  email := v_user.email;
  one_time_password := v_password;
  return next;
end;
$$;

-- Puts back the real password held longer than p_after (all accounts, or one). Returns how many.
create or replace function private.qr_login_restore(p_user uuid default null, p_after interval default interval '0')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hold record;
  v_count integer := 0;
begin
  for v_hold in
    select auth_user_id, saved_password_hash from public.employee_login_password_hold
    where since <= now() - p_after and (p_user is null or auth_user_id = p_user)
    for update skip locked
  loop
    update auth.users set encrypted_password = v_hold.saved_password_hash, updated_at = now()
    where id = v_hold.auth_user_id;
    delete from public.employee_login_password_hold where auth_user_id = v_hold.auth_user_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.sa_create_login_codes(uuid[], integer) from public, anon;
revoke all on function public.sa_list_login_codes() from public, anon;
grant execute on function public.sa_create_login_codes(uuid[], integer) to authenticated;
grant execute on function public.sa_list_login_codes() to authenticated;
revoke all on function private.qr_login_restore(uuid, interval) from public, anon, authenticated;
