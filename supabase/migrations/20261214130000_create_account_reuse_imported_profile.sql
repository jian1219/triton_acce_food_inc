-- Imported people (branch admin, TAFI admin, accountant, owner) already have a profile row but no sign-in.
-- Creating their account now attaches the new sign-in to that existing row (keeping their history)
-- instead of failing on the duplicate email.
create or replace function public.sa_create_account(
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

  -- existing profile row with this email (from an import), not yet linked to a sign-in
  case p_role
    when 'super_admin' then select id into v_profile_id from public.super_admin where lower(email) = v_email;
    when 'tafi_admin' then select id into v_profile_id from public.tafi_admin where lower(email) = v_email;
    when 'branch_admin' then select id into v_profile_id from public.branch_admin where lower(email) = v_email;
    when 'accountant' then select id into v_profile_id from public.accountant where lower(email) = v_email;
    when 'owner' then select id into v_profile_id from public.guest_account where lower(email) = v_email;
    else v_profile_id := null;
  end case;
  if v_profile_id is not null and exists (
    select 1 from public.app_user where role = p_role and profile_id = v_profile_id
  ) then
    raise exception 'An account with this email already exists' using errcode = '23505';
  end if;

  v_hash := extensions.crypt(p_password, extensions.gen_salt('bf'));
  v_auth_id := private.create_auth_user(v_email, v_hash, v_name, p_role);

  if v_profile_id is not null then
    case p_role
      when 'super_admin' then update public.super_admin set name = v_name, email = v_email, password_hash = v_hash where id = v_profile_id;
      when 'tafi_admin' then update public.tafi_admin set name = v_name, email = v_email, password_hash = v_hash where id = v_profile_id;
      when 'branch_admin' then update public.branch_admin set branch_id = p_branch_id, name = v_name, email = v_email, password_hash = v_hash where id = v_profile_id;
      when 'accountant' then update public.accountant set name = v_name, email = v_email, password_hash = v_hash where id = v_profile_id;
      when 'owner' then update public.guest_account set name = v_name, email = v_email, password_hash = v_hash where id = v_profile_id;
    end case;
  else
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
  end if;

  insert into public.app_user (auth_user_id, role, profile_id, branch_id, full_name, email, created_by)
  values (v_auth_id, p_role, v_profile_id, p_branch_id, v_name, v_email, auth.uid());

  perform private.audit('account_created', v_auth_id, v_email, jsonb_build_object('role', p_role, 'branch_id', p_branch_id, 'linked_existing_profile', v_profile_id is not null));
  return v_auth_id;
end;
$$;
