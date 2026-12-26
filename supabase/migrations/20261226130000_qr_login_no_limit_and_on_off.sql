-- QR sign-in codes can now have no time limit (p_valid_minutes = 0: expires_at = 'infinity'),
-- and Super Admin can turn a code off and on again (paused_at) without printing a new one.
-- Cancelling a code (sa_revoke_login_codes) and making a new code still end the old one for good.

alter table public.employee_login_code add column if not exists paused_at timestamptz;

drop function if exists public.sa_list_login_codes();

-- Super Admin: make a code for each account, valid p_valid_minutes (15 minutes to 24 hours),
-- or with no time limit when p_valid_minutes is 0.
create or replace function public.sa_create_login_codes(p_user_ids uuid[], p_valid_minutes integer default 120)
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
    raise exception 'Choose at least one account' using errcode = '22023';
  end if;
  if cardinality(p_user_ids) > 500 then
    raise exception 'Make codes for at most 500 accounts at a time' using errcode = '22023';
  end if;
  if p_valid_minutes is null or (p_valid_minutes <> 0 and (p_valid_minutes < 15 or p_valid_minutes > 1440)) then
    raise exception 'Codes can be valid for 15 minutes to 24 hours, or have no time limit' using errcode = '22023';
  end if;
  v_expires := case when p_valid_minutes = 0 then 'infinity'::timestamptz
    else now() + make_interval(mins => p_valid_minutes) end;

  for v_user in
    select * from public.app_user where public.app_user.auth_user_id = any (p_user_ids)
  loop
    if v_user.role not in ('employee', 'branch_admin', 'store_manager', 'attendance_device') then
      raise exception '% is not an Employee, Branch Admin, Store Manager or attendance tablet account', v_user.full_name using errcode = '22023';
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
      jsonb_build_object('valid_minutes', nullif(p_valid_minutes, 0), 'no_limit', p_valid_minutes = 0, 'role', v_user.role));

    auth_user_id := v_user.auth_user_id;
    code := v_code;
    expires_at := v_expires;
    return next;
  end loop;
end;
$$;

-- Super Admin: the latest code of each account. no_limit is true for a code without a time limit.
create function public.sa_list_login_codes()
returns table (
  auth_user_id uuid, created_at timestamptz, expires_at timestamptz, revoked_at timestamptz,
  use_count integer, last_used_at timestamptz, paused_at timestamptz, no_limit boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select distinct on (c.auth_user_id) c.auth_user_id, c.created_at,
    case when c.expires_at = 'infinity'::timestamptz then null else c.expires_at end,
    c.revoked_at, c.use_count, c.last_used_at, c.paused_at, c.expires_at = 'infinity'::timestamptz
  from public.employee_login_code as c
  order by c.auth_user_id, c.created_at desc;
end;
$$;

-- Super Admin: turn an account's working code off (p_on = false) or back on (p_on = true).
create or replace function public.sa_set_login_code_on(p_user uuid, p_on boolean)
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
  set paused_at = case when p_on then null else now() end
  where auth_user_id = p_user and revoked_at is null and expires_at > now()
    and (paused_at is null) = not p_on;
  get diagnostics v_count = row_count;
  select email into v_email from public.app_user where auth_user_id = p_user;
  perform private.audit(case when p_on then 'login_code_turned_on' else 'login_code_turned_off' end,
    p_user, v_email, jsonb_build_object('codes', v_count));
  return v_count;
end;
$$;

-- Anyone holding a code: whose it is and whether it works now.
create or replace function public.qr_login_peek(p_code text)
returns table (status text, full_name text, branch_name text, role text)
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
    when v_code.paused_at is not null then 'off'
    when v_user.auth_user_id is null or not v_user.is_active
      or v_user.role not in ('employee', 'branch_admin', 'store_manager', 'attendance_device') then 'disabled'
    else 'ok' end;
  if status = 'ok' then
    full_name := v_user.full_name;
    role := v_user.role::text;
    branch_name := (select b.name from public.branch as b
      where b.id = coalesce(v_user.branch_id, (select e.branch_id from public.employee as e where e.id = v_user.employee_id)));
  end if;
  return next;
end;
$$;

-- Signs in with a code (any number of times while it works): returns the account's email and a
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
  if v_code.paused_at is not null then
    raise exception 'This QR code is turned off. Ask the Super Admin to turn it on.' using errcode = '22023';
  end if;

  select * into v_user from public.app_user where public.app_user.auth_user_id = v_code.auth_user_id;
  if not found or not v_user.is_active or v_user.role not in ('employee', 'branch_admin', 'store_manager', 'attendance_device') then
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

revoke all on function public.sa_list_login_codes() from public, anon;
revoke all on function public.sa_set_login_code_on(uuid, boolean) from public, anon;
grant execute on function public.sa_list_login_codes() to authenticated;
grant execute on function public.sa_set_login_code_on(uuid, boolean) to authenticated;
