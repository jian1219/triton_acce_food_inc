-- Phase 1 security foundation for Triton Ace Food Inc.
--
-- 1. Every web user signs in with Supabase Auth. public.app_user links each auth user to a role
--    (and to the existing role tables, so the existing RPCs keep working).
-- 2. The four role session tables move to the private schema. Views with the old names show a
--    session only to the auth user who owns it, only while that account is active, and, for
--    device accounts, only inside the few RPCs that device is allowed to call. The ~340 existing
--    "session_token = p_session_token" checks therefore become bound to the signed-in user
--    without rewriting any of those functions.
-- 3. Super Admin manages every account, branch, device and session through sa_* functions that
--    check the caller's Supabase Auth identity (no password is ever sent from the browser again).
-- 4. Nothing in public is executable by anon any more, except the employee mobile-app functions,
--    which stay as they are until that app moves to Supabase Auth.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------------------------

create type public.app_role as enum (
  'super_admin', 'tafi_admin', 'branch_admin', 'accountant', 'owner',
  'attendance_device', 'scanner_device'
);

create table public.app_user (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  role public.app_role not null,
  profile_id uuid,                     -- id in super_admin / tafi_admin / branch_admin / accountant / guest_account
  branch_id uuid references public.branch (id) on delete cascade,
  full_name text not null,
  email text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz,
  constraint app_user_email_lower check (email = lower(email)),
  constraint app_user_branch_required check (
    (role in ('branch_admin', 'attendance_device', 'scanner_device')) = (branch_id is not null)
  )
);
create unique index app_user_email_key on public.app_user (email);
create index app_user_branch_idx on public.app_user (branch_id);
alter table public.app_user enable row level security;

create table public.app_audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  action text not null,
  target_id uuid,
  target_label text,
  details jsonb not null default '{}'::jsonb
);
create index app_audit_log_created_idx on public.app_audit_log (created_at desc);
alter table public.app_audit_log enable row level security;

-- RPCs a device session may call. Everything else is invisible to a device session.
create table private.device_scope_rpc (
  scope text not null,
  rpc_name text not null,
  primary key (scope, rpc_name)
);
insert into private.device_scope_rpc (scope, rpc_name) values
  ('attendance', 'branch_admin_cancel_facial_enrollment_request'),
  ('attendance', 'branch_admin_poll_facial_enrollment_request'),
  ('attendance', 'branch_admin_get_attendance_mode'),
  ('attendance', 'branch_admin_set_attendance_mode'),
  ('attendance', 'branch_admin_get_manual_attendance_enabled'),
  ('attendance', 'branch_admin_get_attendance_period_control'),
  ('attendance', 'branch_admin_list_attendance'),
  ('attendance', 'branch_admin_get_facial_attendance_progress'),
  ('attendance', 'branch_admin_list_face_enrollments'),
  ('attendance', 'branch_admin_list_face_templates'),
  ('attendance', 'branch_admin_mark_facial_attendance'),
  ('attendance', 'branch_admin_save_face_template_for_request'),
  ('scanner', 'branch_admin_list_inventory_ref'),
  ('scanner', 'branch_admin_scan_counter_inventory_in'),
  ('scanner', 'branch_admin_scan_counter_inventory_out');

-- ---------------------------------------------------------------------------------------------
-- Sessions: move the tables to private, put user-bound views in their place
-- ---------------------------------------------------------------------------------------------

create function private.session_visible(p_owner uuid, p_scope text, p_revoked_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_revoked_at is null
    and p_owner is not null
    and p_owner = auth.uid()
    and exists (
      select 1 from public.app_user u
      where u.auth_user_id = p_owner and u.is_active
    )
    and (
      p_scope = 'full'
      or exists (
        select 1 from private.device_scope_rpc r
        where r.scope = p_scope
          and current_setting('request.path', true) = '/rpc/' || r.rpc_name
      )
    );
$$;

-- Sessions created before this migration belong to nobody and could never be validated again.
delete from public.tafi_admin_session;
delete from public.branch_admin_session;
delete from public.accountant_session;
delete from public.guest_session;

alter table public.tafi_admin_session set schema private;
alter table private.tafi_admin_session rename to tafi_admin_session_store;
alter table public.branch_admin_session set schema private;
alter table private.branch_admin_session rename to branch_admin_session_store;
alter table public.accountant_session set schema private;
alter table private.accountant_session rename to accountant_session_store;
alter table public.guest_session set schema private;
alter table private.guest_session rename to guest_session_store;

alter table private.tafi_admin_session_store
  add column auth_user_id uuid references auth.users (id) on delete cascade,
  add column scope text not null default 'full',
  add column revoked_at timestamptz,
  add column user_agent text;
alter table private.branch_admin_session_store
  add column auth_user_id uuid references auth.users (id) on delete cascade,
  add column scope text not null default 'full',
  add column revoked_at timestamptz,
  add column user_agent text;
alter table private.accountant_session_store
  add column auth_user_id uuid references auth.users (id) on delete cascade,
  add column scope text not null default 'full',
  add column revoked_at timestamptz,
  add column user_agent text;
alter table private.guest_session_store
  add column auth_user_id uuid references auth.users (id) on delete cascade,
  add column scope text not null default 'full',
  add column revoked_at timestamptz,
  add column user_agent text;

create index on private.tafi_admin_session_store (auth_user_id);
create index on private.branch_admin_session_store (auth_user_id);
create index on private.accountant_session_store (auth_user_id);
create index on private.guest_session_store (auth_user_id);

create view public.tafi_admin_session with (security_barrier) as
  select s.session_token, s.tafi_admin_id, s.created_at, s.expires_at
  from private.tafi_admin_session_store s
  where private.session_visible(s.auth_user_id, s.scope, s.revoked_at);

create view public.branch_admin_session with (security_barrier) as
  select s.session_token, s.branch_admin_id, s.expires_at, s.created_at
  from private.branch_admin_session_store s
  where private.session_visible(s.auth_user_id, s.scope, s.revoked_at);

create view public.accountant_session with (security_barrier) as
  select s.session_token, s.accountant_id, s.created_at, s.expires_at
  from private.accountant_session_store s
  where private.session_visible(s.auth_user_id, s.scope, s.revoked_at);

create view public.guest_session with (security_barrier) as
  select s.session_token, s.guest_account_id, s.created_at, s.expires_at
  from private.guest_session_store s
  where private.session_visible(s.auth_user_id, s.scope, s.revoked_at);

revoke all on public.tafi_admin_session, public.branch_admin_session,
  public.accountant_session, public.guest_session from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

create function private.audit(p_action text, p_target_id uuid, p_target_label text, p_details jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.app_audit_log (actor_id, actor_email, action, target_id, target_label, details)
  values (
    auth.uid(),
    (select u.email from public.app_user u where u.auth_user_id = auth.uid()),
    p_action, p_target_id, p_target_label, coalesce(p_details, '{}'::jsonb)
  );
$$;

create function private.require_super_admin()
returns public.app_user
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
begin
  select * into v_user from public.app_user
  where auth_user_id = auth.uid() and role = 'super_admin' and is_active;
  if not found then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;
  return v_user;
end;
$$;

create function private.check_password_strength(p_password text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_password is null or length(p_password) < 10
     or p_password !~ '[A-Za-z]' or p_password !~ '[0-9]' then
    raise exception 'Password must be at least 10 characters and include letters and numbers'
      using errcode = '22023';
  end if;
end;
$$;

create function private.revoke_user_sessions(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.tafi_admin_session_store set revoked_at = now() where auth_user_id = p_user and revoked_at is null;
  update private.branch_admin_session_store set revoked_at = now() where auth_user_id = p_user and revoked_at is null;
  update private.accountant_session_store set revoked_at = now() where auth_user_id = p_user and revoked_at is null;
  update private.guest_session_store set revoked_at = now() where auth_user_id = p_user and revoked_at is null;
  -- Signs the user out of Supabase Auth everywhere (their refresh tokens stop working).
  delete from auth.sessions where user_id = p_user;
end;
$$;

-- Creates the Supabase Auth user. p_password_hash lets existing bcrypt hashes move over unchanged.
create function private.create_auth_user(p_email text, p_password_hash text, p_full_name text, p_role public.app_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    p_email, p_password_hash, now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'app_role', p_role),
    jsonb_build_object('full_name', p_full_name), now(), now(),
    '', '', '', '', '', '', '', ''
  );

  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (
    v_id::text, v_id,
    jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true),
    'email', null, now(), now()
  );

  return v_id;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Sign-in bridge: called right after supabase.auth.signInWithPassword
-- ---------------------------------------------------------------------------------------------

create function public.app_start_session(p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_token uuid := gen_random_uuid();
  v_expires timestamptz := now() + interval '12 hours';
  v_branch public.branch;
  v_branch_admin_id uuid;
  v_profile jsonb;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid();
  if not found then
    raise exception 'This account has no access to the Triton workspace' using errcode = '42501';
  end if;
  if not v_user.is_active then
    raise exception 'This account is disabled. Contact the Super Admin.' using errcode = '42501';
  end if;

  if v_user.branch_id is not null then
    select * into v_branch from public.branch where id = v_user.branch_id;
  end if;

  case v_user.role
    when 'super_admin' then
      v_token := null;
      v_profile := jsonb_build_object('user_id', v_user.profile_id, 'full_name', v_user.full_name, 'user_email', v_user.email);

    when 'tafi_admin' then
      delete from private.tafi_admin_session_store where expires_at <= now() - interval '30 days';
      insert into private.tafi_admin_session_store (session_token, tafi_admin_id, expires_at, auth_user_id, user_agent)
      values (v_token, v_user.profile_id, v_expires, v_user.auth_user_id, left(p_user_agent, 300));
      v_profile := jsonb_build_object('admin_id', v_user.profile_id, 'admin_name', v_user.full_name, 'admin_email', v_user.email);

    when 'accountant' then
      delete from private.accountant_session_store where expires_at <= now() - interval '30 days';
      insert into private.accountant_session_store (session_token, accountant_id, expires_at, auth_user_id, user_agent)
      values (v_token, v_user.profile_id, v_expires, v_user.auth_user_id, left(p_user_agent, 300));
      v_profile := jsonb_build_object('accountant_id', v_user.profile_id, 'accountant_name', v_user.full_name, 'accountant_email', v_user.email);

    when 'owner' then
      delete from private.guest_session_store where expires_at <= now() - interval '30 days';
      insert into private.guest_session_store (session_token, guest_account_id, expires_at, auth_user_id, user_agent)
      values (v_token, v_user.profile_id, v_expires, v_user.auth_user_id, left(p_user_agent, 300));
      v_profile := jsonb_build_object('guest_account_id', v_user.profile_id, 'guest_name', v_user.full_name, 'guest_email', v_user.email);

    else -- branch_admin, attendance_device, scanner_device
      if v_branch.id is null then
        raise exception 'This account is not assigned to a branch' using errcode = '42501';
      end if;
      if v_user.role = 'branch_admin' then
        v_branch_admin_id := v_user.profile_id;
      else
        -- Devices act on behalf of the branch's first admin, limited to their scope's RPCs.
        select ba.id into v_branch_admin_id from public.branch_admin ba
        where ba.branch_id = v_branch.id order by ba.created_at limit 1;
        if v_branch_admin_id is null then
          raise exception 'This branch has no Branch Admin yet. Ask the Super Admin to create one first.' using errcode = '42501';
        end if;
      end if;
      delete from private.branch_admin_session_store where expires_at <= now() - interval '30 days';
      insert into private.branch_admin_session_store (session_token, branch_admin_id, expires_at, auth_user_id, scope, user_agent)
      values (
        v_token, v_branch_admin_id, v_expires, v_user.auth_user_id,
        case v_user.role when 'attendance_device' then 'attendance' when 'scanner_device' then 'scanner' else 'full' end,
        left(p_user_agent, 300)
      );
      v_profile := jsonb_build_object(
        'admin_id', v_branch_admin_id, 'admin_name', v_user.full_name, 'admin_email', v_user.email,
        'branch_id', v_branch.id, 'branch_name', v_branch.name, 'branch_location', v_branch.location
      );
  end case;

  update public.app_user set last_seen_at = now() where auth_user_id = v_user.auth_user_id;
  perform private.audit('sign_in', v_user.auth_user_id, v_user.email, jsonb_build_object('role', v_user.role));

  return jsonb_build_object(
    'role', v_user.role,
    'full_name', v_user.full_name,
    'email', v_user.email,
    'branch_id', v_user.branch_id,
    'branch_name', v_branch.name,
    'profile', v_profile || jsonb_build_object('session_token', v_token, 'session_expires_at', v_expires)
  );
end;
$$;

create function public.app_end_session(p_session_token uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then return; end if;
  update private.tafi_admin_session_store set revoked_at = now()
    where auth_user_id = auth.uid() and revoked_at is null and (p_session_token is null or session_token = p_session_token);
  update private.branch_admin_session_store set revoked_at = now()
    where auth_user_id = auth.uid() and revoked_at is null and (p_session_token is null or session_token = p_session_token);
  update private.accountant_session_store set revoked_at = now()
    where auth_user_id = auth.uid() and revoked_at is null and (p_session_token is null or session_token = p_session_token);
  update private.guest_session_store set revoked_at = now()
    where auth_user_id = auth.uid() and revoked_at is null and (p_session_token is null or session_token = p_session_token);
  perform private.audit('sign_out', auth.uid(), null);
end;
$$;

create function public.app_change_own_password(p_new_password text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;
  if v_user.role in ('attendance_device', 'scanner_device') then
    raise exception 'Device passwords are managed by the Super Admin' using errcode = '42501';
  end if;
  perform private.check_password_strength(p_new_password);
  update auth.users set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')), updated_at = now()
  where id = v_user.auth_user_id;
  perform private.audit('password_changed', v_user.auth_user_id, v_user.email);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Super Admin control center
-- ---------------------------------------------------------------------------------------------

create function public.sa_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return jsonb_build_object(
    'accounts', (
      select coalesce(jsonb_object_agg(role, jsonb_build_object('total', total, 'active', active)), '{}'::jsonb)
      from (select role, count(*) total, count(*) filter (where is_active) active from public.app_user group by role) r
    ),
    'branches', (select count(*) from public.branch),
    'active_sessions', (
      select count(*) from (
        select session_token from private.tafi_admin_session_store where revoked_at is null and expires_at > now()
        union all select session_token from private.branch_admin_session_store where revoked_at is null and expires_at > now()
        union all select session_token from private.accountant_session_store where revoked_at is null and expires_at > now()
        union all select session_token from private.guest_session_store where revoked_at is null and expires_at > now()
      ) s
    ),
    'sign_ins_today', (
      select count(*) from public.app_audit_log
      where action = 'sign_in' and created_at >= date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
    )
  );
end;
$$;

create function public.sa_list_accounts()
returns table (
  auth_user_id uuid, role public.app_role, full_name text, email text, branch_id uuid, branch_name text,
  is_active boolean, created_at timestamptz, last_seen_at timestamptz, active_sessions bigint
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select u.auth_user_id, u.role, u.full_name, u.email, u.branch_id, b.name, u.is_active, u.created_at, u.last_seen_at,
    (
      (select count(*) from private.tafi_admin_session_store s where s.auth_user_id = u.auth_user_id and s.revoked_at is null and s.expires_at > now())
      + (select count(*) from private.branch_admin_session_store s where s.auth_user_id = u.auth_user_id and s.revoked_at is null and s.expires_at > now())
      + (select count(*) from private.accountant_session_store s where s.auth_user_id = u.auth_user_id and s.revoked_at is null and s.expires_at > now())
      + (select count(*) from private.guest_session_store s where s.auth_user_id = u.auth_user_id and s.revoked_at is null and s.expires_at > now())
    )
  from public.app_user u
  left join public.branch b on b.id = u.branch_id
  order by u.role, u.full_name;
end;
$$;

create function public.sa_create_account(
  p_role public.app_role, p_full_name text, p_email text, p_password text, p_branch_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_name text := trim(p_full_name);
  v_hash text;
  v_auth_id uuid;
  v_profile_id uuid;
begin
  perform private.require_super_admin();
  if v_name = '' or v_name is null then raise exception 'Name is required' using errcode = '22023'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  perform private.check_password_strength(p_password);
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'An account with this email already exists' using errcode = '23505';
  end if;
  if p_role in ('branch_admin', 'attendance_device', 'scanner_device') then
    if p_branch_id is null or not exists (select 1 from public.branch where id = p_branch_id) then
      raise exception 'Choose a branch for this account' using errcode = '22023';
    end if;
  else
    p_branch_id := null;
  end if;

  v_hash := extensions.crypt(p_password, extensions.gen_salt('bf'));
  v_auth_id := private.create_auth_user(v_email, v_hash, v_name, p_role);

  case p_role
    when 'super_admin' then
      insert into public.super_admin (name, email, password_hash) values (v_name, v_email, v_hash) returning id into v_profile_id;
    when 'tafi_admin' then
      insert into public.tafi_admin (name, email, password_hash) values (v_name, v_email, v_hash) returning id into v_profile_id;
    when 'branch_admin' then
      insert into public.branch_admin (branch_id, name, email, password_hash) values (p_branch_id, v_name, v_email, v_hash) returning id into v_profile_id;
    when 'accountant' then
      insert into public.accountant (name, email, password_hash) values (v_name, v_email, v_hash) returning id into v_profile_id;
    when 'owner' then
      insert into public.guest_account (name, email, password_hash) values (v_name, v_email, v_hash) returning id into v_profile_id;
    else
      v_profile_id := null; -- device accounts have no row in the legacy role tables
  end case;

  insert into public.app_user (auth_user_id, role, profile_id, branch_id, full_name, email, created_by)
  values (v_auth_id, p_role, v_profile_id, p_branch_id, v_name, v_email, auth.uid());

  perform private.audit('account_created', v_auth_id, v_email, jsonb_build_object('role', p_role, 'branch_id', p_branch_id));
  return v_auth_id;
end;
$$;

create function public.sa_update_account(p_user uuid, p_full_name text, p_email text, p_branch_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_email text := lower(trim(p_email));
  v_name text := trim(p_full_name);
begin
  perform private.require_super_admin();
  select * into v_user from public.app_user where auth_user_id = p_user;
  if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
  if v_name = '' or v_name is null then raise exception 'Name is required' using errcode = '22023'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  if exists (select 1 from auth.users where lower(email) = v_email and id <> p_user) then
    raise exception 'Another account already uses this email' using errcode = '23505';
  end if;
  if v_user.role in ('branch_admin', 'attendance_device', 'scanner_device') then
    if p_branch_id is null or not exists (select 1 from public.branch where id = p_branch_id) then
      raise exception 'Choose a branch for this account' using errcode = '22023';
    end if;
  else
    p_branch_id := null;
  end if;

  update auth.users set email = v_email, updated_at = now(),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', v_name)
  where id = p_user;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', v_email), updated_at = now()
  where user_id = p_user and provider = 'email';
  update public.app_user set full_name = v_name, email = v_email, branch_id = p_branch_id, updated_at = now()
  where auth_user_id = p_user;

  case v_user.role
    when 'super_admin' then update public.super_admin set name = v_name, email = v_email where id = v_user.profile_id;
    when 'tafi_admin' then update public.tafi_admin set name = v_name, email = v_email where id = v_user.profile_id;
    when 'branch_admin' then update public.branch_admin set name = v_name, email = v_email, branch_id = p_branch_id where id = v_user.profile_id;
    when 'accountant' then update public.accountant set name = v_name, email = v_email where id = v_user.profile_id;
    when 'owner' then update public.guest_account set name = v_name, email = v_email where id = v_user.profile_id;
    else null;
  end case;

  if v_user.branch_id is distinct from p_branch_id then
    perform private.revoke_user_sessions(p_user);
  end if;
  perform private.audit('account_updated', p_user, v_email,
    jsonb_build_object('old_email', v_user.email, 'old_branch_id', v_user.branch_id, 'branch_id', p_branch_id));
end;
$$;

create function public.sa_set_account_active(p_user uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
begin
  perform private.require_super_admin();
  select * into v_user from public.app_user where auth_user_id = p_user;
  if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
  if not p_active and p_user = auth.uid() then
    raise exception 'You cannot disable your own account' using errcode = '42501';
  end if;
  if not p_active and v_user.role = 'super_admin'
     and (select count(*) from public.app_user where role = 'super_admin' and is_active) <= 1 then
    raise exception 'At least one Super Admin must stay active' using errcode = '42501';
  end if;

  update public.app_user set is_active = p_active, updated_at = now() where auth_user_id = p_user;
  update auth.users set banned_until = case when p_active then null else 'infinity'::timestamptz end, updated_at = now()
  where id = p_user;
  if not p_active then
    perform private.revoke_user_sessions(p_user);
  end if;
  perform private.audit(case when p_active then 'account_enabled' else 'account_disabled' end, p_user, v_user.email);
end;
$$;

create function public.sa_reset_password(p_user uuid, p_new_password text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_hash text;
begin
  perform private.require_super_admin();
  select * into v_user from public.app_user where auth_user_id = p_user;
  if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
  perform private.check_password_strength(p_new_password);
  v_hash := extensions.crypt(p_new_password, extensions.gen_salt('bf'));
  update auth.users set encrypted_password = v_hash, updated_at = now() where id = p_user;
  perform private.revoke_user_sessions(p_user);
  perform private.audit('password_reset', p_user, v_user.email);
end;
$$;

create function public.sa_revoke_sessions(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  perform private.require_super_admin();
  select email into v_email from public.app_user where auth_user_id = p_user;
  if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
  perform private.revoke_user_sessions(p_user);
  perform private.audit('sessions_revoked', p_user, v_email);
end;
$$;

create function public.sa_list_sessions()
returns table (
  session_token uuid, auth_user_id uuid, full_name text, email text, role public.app_role,
  scope text, created_at timestamptz, expires_at timestamptz, user_agent text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select s.session_token, u.auth_user_id, u.full_name, u.email, u.role, s.scope, s.created_at, s.expires_at, s.user_agent
  from (
    select t.session_token, t.auth_user_id, t.scope, t.created_at, t.expires_at, t.user_agent, t.revoked_at from private.tafi_admin_session_store t
    union all select t.session_token, t.auth_user_id, t.scope, t.created_at, t.expires_at, t.user_agent, t.revoked_at from private.branch_admin_session_store t
    union all select t.session_token, t.auth_user_id, t.scope, t.created_at, t.expires_at, t.user_agent, t.revoked_at from private.accountant_session_store t
    union all select t.session_token, t.auth_user_id, t.scope, t.created_at, t.expires_at, t.user_agent, t.revoked_at from private.guest_session_store t
  ) s
  join public.app_user u on u.auth_user_id = s.auth_user_id
  where s.revoked_at is null and s.expires_at > now()
  order by s.created_at desc;
end;
$$;

create function public.sa_list_branches()
returns table (
  branch_id uuid, branch_name text, branch_location text, created_at timestamptz,
  admins bigint, devices bigint
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select b.id, b.name, b.location, b.created_at,
    (select count(*) from public.app_user u where u.branch_id = b.id and u.role = 'branch_admin'),
    (select count(*) from public.app_user u where u.branch_id = b.id and u.role in ('attendance_device', 'scanner_device'))
  from public.branch b
  order by b.name;
end;
$$;

create function public.sa_save_branch(p_branch_id uuid, p_name text, p_location text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_branch_id;
  v_name text := trim(p_name);
begin
  perform private.require_super_admin();
  if v_name = '' or v_name is null then raise exception 'Branch name is required' using errcode = '22023'; end if;
  if v_id is null then
    insert into public.branch (name, location) values (v_name, coalesce(trim(p_location), '')) returning id into v_id;
    perform private.audit('branch_created', v_id, v_name);
  else
    update public.branch set name = v_name, location = coalesce(trim(p_location), '') where id = v_id;
    if not found then raise exception 'Branch not found' using errcode = 'P0002'; end if;
    perform private.audit('branch_updated', v_id, v_name);
  end if;
  return v_id;
end;
$$;

create function public.sa_audit_log(p_limit integer default 200)
returns setof public.app_audit_log
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query select * from public.app_audit_log order by created_at desc limit least(greatest(p_limit, 1), 1000);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Move the existing Super Admin row(s) into Supabase Auth with the same password
-- ---------------------------------------------------------------------------------------------

do $$
declare
  r record;
  v_auth_id uuid;
begin
  for r in select * from public.super_admin loop
    if exists (select 1 from auth.users where lower(email) = lower(r.email)) then
      continue;
    end if;
    v_auth_id := private.create_auth_user(lower(r.email), r.password_hash, r.name, 'super_admin');
    insert into public.app_user (auth_user_id, role, profile_id, full_name, email)
    values (v_auth_id, 'super_admin', r.id, r.name, lower(r.email));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Lock down function access
-- ---------------------------------------------------------------------------------------------

-- New functions are no longer executable by everyone by default.
alter default privileges for role postgres in schema public revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon;

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  loop
    if f.proname like 'employee_app\_%' then
      continue; -- mobile employee app: unchanged until it moves to Supabase Auth
    end if;
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.proname in (
         'super_admin_login', 'tafi_admin_login', 'branch_admin_login', 'accountant_login', 'guest_login'
       )
       or f.proname like 'super_admin\_%' then
      -- Password-based logins and password-per-call Super Admin functions are retired.
      execute format('revoke execute on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;

-- Trigger functions and internal helpers never need to be called through the API.
revoke execute on function public.employee_app_revoke_sessions_on_password_change() from public, anon, authenticated;
revoke execute on function public.employee_app_revoke_sessions_on_status_change() from public, anon, authenticated;

-- Supabase grants new tables to anon/authenticated by default; these are reached only through functions.
revoke all on public.app_user, public.app_audit_log from public, anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
