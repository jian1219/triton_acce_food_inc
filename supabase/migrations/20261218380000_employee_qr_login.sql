-- One-time QR sign-in codes for the employee app.
--
-- Super Admin prints a QR code per employee account. It opens /employee?c=<code>. The code works
-- once, until it expires, and a new code for the same account cancels the old unused ones. Only a
-- SHA-256 hash of the code is stored.
--
-- Signing in: Supabase Auth only issues sessions for a password (or a link sent by email), so
-- redeeming a code gives the account a random one-time password for a moment: qr_login_redeem
-- saves the account's real password hash, sets the one-time one and returns it; the app signs in
-- with it and calls qr_login_finish, which puts the real password back. If the app never calls
-- it, a one-minute job puts it back after two minutes. The employee's own password keeps working.

create table if not exists public.employee_login_code (
  id uuid primary key default gen_random_uuid(),
  code_hash bytea not null unique,
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  saved_password_hash text,
  restored_at timestamptz
);

create index if not exists employee_login_code_user_idx on public.employee_login_code (auth_user_id, created_at desc);
create index if not exists employee_login_code_restore_idx on public.employee_login_code (used_at)
  where saved_password_hash is not null and restored_at is null;

alter table public.employee_login_code enable row level security;
revoke all on public.employee_login_code from public, anon, authenticated;

-- Super Admin: make a code for each account (employee accounts only). Returns the codes once.
create or replace function public.sa_create_login_codes(p_user_ids uuid[], p_valid_days integer default 30)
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
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 365 then
    raise exception 'Codes can be valid for 1 to 365 days' using errcode = '22023';
  end if;
  v_expires := now() + make_interval(days => p_valid_days);

  for v_user in
    select * from public.app_user where public.app_user.auth_user_id = any (p_user_ids)
  loop
    if v_user.role <> 'employee' then
      raise exception '% is not an employee app account', v_user.full_name using errcode = '22023';
    end if;
    if not v_user.is_active then
      raise exception '% is disabled. Enable the account first.', v_user.full_name using errcode = '22023';
    end if;

    -- A new code cancels this account's older unused ones.
    update public.employee_login_code as old
    set revoked_at = now()
    where old.auth_user_id = v_user.auth_user_id and old.used_at is null and old.revoked_at is null;

    v_code := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
    insert into public.employee_login_code (code_hash, auth_user_id, created_by, expires_at)
    values (extensions.digest(v_code, 'sha256'), v_user.auth_user_id, auth.uid(), v_expires);

    perform private.audit('login_code_created', v_user.auth_user_id, v_user.email,
      jsonb_build_object('valid_days', p_valid_days));

    auth_user_id := v_user.auth_user_id;
    code := v_code;
    expires_at := v_expires;
    return next;
  end loop;
end;
$$;

-- Super Admin: the latest code of each employee account, to show what was printed or used.
create or replace function public.sa_list_login_codes()
returns table (auth_user_id uuid, created_at timestamptz, expires_at timestamptz, used_at timestamptz, revoked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select distinct on (c.auth_user_id) c.auth_user_id, c.created_at, c.expires_at, c.used_at, c.revoked_at
  from public.employee_login_code as c
  order by c.auth_user_id, c.created_at desc;
end;
$$;

-- Super Admin: cancel an account's unused codes (a lost printout).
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
  where auth_user_id = p_user and used_at is null and revoked_at is null;
  get diagnostics v_count = row_count;
  select email into v_email from public.app_user where auth_user_id = p_user;
  perform private.audit('login_code_revoked', p_user, v_email, jsonb_build_object('codes', v_count));
  return v_count;
end;
$$;

-- Anyone holding a code: whose it is and whether it still works (does not use it up).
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
    when v_code.used_at is not null then 'used'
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

-- Uses a code up and returns the account's email with a one-time password to sign in with.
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
  if v_code.used_at is not null then
    raise exception 'This QR code was already used. Ask the Super Admin for a new one.' using errcode = '22023';
  end if;
  if v_code.revoked_at is not null then
    raise exception 'This QR code was replaced by a newer one.' using errcode = '22023';
  end if;
  if v_code.expires_at <= now() then
    raise exception 'This QR code has expired. Ask the Super Admin for a new one.' using errcode = '22023';
  end if;

  select * into v_user from public.app_user where public.app_user.auth_user_id = v_code.auth_user_id;
  if not found or not v_user.is_active or v_user.role <> 'employee' then
    raise exception 'This account cannot sign in. Ask the Super Admin.' using errcode = '22023';
  end if;

  v_password := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', 'xyz') || '9a';

  update public.employee_login_code
  set used_at = now(),
      saved_password_hash = (select u.encrypted_password from auth.users as u where u.id = v_code.auth_user_id)
  where id = v_code.id;

  update auth.users
  set encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf')), updated_at = now()
  where id = v_code.auth_user_id;

  perform private.audit('login_code_used', v_code.auth_user_id, v_user.email);

  email := v_user.email;
  one_time_password := v_password;
  return next;
end;
$$;

-- Puts back the real password of codes used more than p_after ago. Returns how many.
create or replace function private.qr_login_restore(p_user uuid default null, p_after interval default interval '0')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code record;
  v_count integer := 0;
begin
  for v_code in
    select id, auth_user_id, saved_password_hash from public.employee_login_code
    where saved_password_hash is not null and restored_at is null
      and used_at <= now() - p_after
      and (p_user is null or auth_user_id = p_user)
    for update skip locked
  loop
    update auth.users set encrypted_password = v_code.saved_password_hash, updated_at = now()
    where id = v_code.auth_user_id;
    update public.employee_login_code set saved_password_hash = null, restored_at = now() where id = v_code.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Called by the app right after signing in with the one-time password.
create or replace function public.qr_login_finish()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  perform private.qr_login_restore(auth.uid());
end;
$$;

revoke all on function public.sa_create_login_codes(uuid[], integer) from public, anon;
revoke all on function public.sa_list_login_codes() from public, anon;
revoke all on function public.sa_revoke_login_codes(uuid) from public, anon;
grant execute on function public.sa_create_login_codes(uuid[], integer) to authenticated;
grant execute on function public.sa_list_login_codes() to authenticated;
grant execute on function public.sa_revoke_login_codes(uuid) to authenticated;

revoke all on function public.qr_login_peek(text) from public;
revoke all on function public.qr_login_redeem(text) from public;
grant execute on function public.qr_login_peek(text) to anon, authenticated;
grant execute on function public.qr_login_redeem(text) to anon, authenticated;

revoke all on function public.qr_login_finish() from public, anon;
grant execute on function public.qr_login_finish() to authenticated;

revoke all on function private.qr_login_restore(uuid, interval) from public, anon, authenticated;

-- Safety net: real passwords are back within about three minutes even if the app never finished.
create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'qr-login-restore-passwords') then
    perform cron.unschedule('qr-login-restore-passwords');
  end if;
  perform cron.schedule('qr-login-restore-passwords', '* * * * *',
    $job$select private.qr_login_restore(null, interval '2 minutes')$job$);
end;
$$;
