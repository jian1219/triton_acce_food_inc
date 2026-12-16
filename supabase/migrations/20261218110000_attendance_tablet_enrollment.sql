-- Face enrollment straight from the attendance tablet.
--
-- * The tablet (attendance device account, or a Branch Admin) shows a light roster: employee
--   code, name, position and how many face profiles each has. No pay or personal details.
-- * Enrolling or removing a face needs a manager to unlock the tablet with their own email and
--   password: Branch Admin or Store Manager of this branch, TAFI Admin or Super Admin. The unlock
--   lasts 10 minutes (renewed on each use) and is checked on every save, so an employee cannot
--   enroll someone else's face on an unattended tablet.
-- * Wrong passwords are counted per branch: 5 wrong tries in 15 minutes lock the unlock for
--   15 minutes.
-- * Only the face template (numbers) is stored, never a photo.

create table private.attendance_tablet_unlock (
  token uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch(id) on delete cascade,
  approver_auth_id uuid not null references auth.users(id) on delete cascade,
  approver_name text not null,
  approver_role public.app_role not null,
  approver_profile_id uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create table private.attendance_tablet_unlock_attempt (
  id bigint generated always as identity primary key,
  branch_id uuid not null references public.branch(id) on delete cascade,
  email text,
  succeeded boolean not null,
  attempted_at timestamptz not null default now()
);
create index attendance_tablet_unlock_attempt_branch_idx
  on private.attendance_tablet_unlock_attempt (branch_id, attempted_at desc);

revoke all on table private.attendance_tablet_unlock, private.attendance_tablet_unlock_attempt
  from public, anon, authenticated;

-- Branch of a valid Branch Admin / attendance tablet session.
create function private.attendance_tablet_branch(p_session_token uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select branch_admin.branch_id into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if v_branch_id is null then
    raise exception 'Tablet session is invalid or expired. Sign in again.' using errcode = '28000';
  end if;
  return v_branch_id;
end;
$$;

-- A live manager unlock for this branch; renews it for another 10 minutes.
create function private.attendance_tablet_require_unlock(p_branch_id uuid, p_unlock uuid)
returns private.attendance_tablet_unlock
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unlock private.attendance_tablet_unlock;
begin
  update private.attendance_tablet_unlock as u
  set expires_at = now() + interval '10 minutes'
  where u.token = p_unlock and u.branch_id = p_branch_id
    and u.revoked_at is null and u.expires_at > now()
    and exists (select 1 from public.app_user a where a.auth_user_id = u.approver_auth_id and a.is_active)
  returning * into v_unlock;
  if not found then
    raise exception 'Manager unlock has expired. Unlock the tablet again.' using errcode = '42501';
  end if;
  return v_unlock;
end;
$$;

revoke all on function private.attendance_tablet_branch(uuid) from public, anon, authenticated;
revoke all on function private.attendance_tablet_require_unlock(uuid, uuid) from public, anon, authenticated;

-- Employees of the tablet's branch with their face profile count.
create function public.attendance_tablet_roster(p_session_token uuid)
returns table (employee_code text, employee_name text, employee_position text, profile_count integer, enrolled_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
begin
  return query
  select e.employee_code, e.name, e.position,
    count(t.profile_slot)::integer, max(t.enrolled_at)
  from public.employee e
  left join public.branch_employee_face_template t on t.employee_id = e.id and t.branch_id = e.branch_id
  where e.branch_id = v_branch_id and e.employment_status = 'active'
  group by e.id, e.employee_code, e.name, e.position
  order by e.name, e.employee_code;
end;
$$;

-- Manager unlock with their own email and password. Returns jsonb so a wrong try is still counted.
create function public.attendance_tablet_unlock(p_session_token uuid, p_email text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user public.app_user;
  v_hash text;
  v_failures integer;
  v_token uuid;
  v_expires timestamptz := now() + interval '10 minutes';
begin
  select count(*) into v_failures
  from private.attendance_tablet_unlock_attempt
  where branch_id = v_branch_id and not succeeded and attempted_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'error', 'Too many wrong tries. Wait 15 minutes and try again.');
  end if;

  select u.* into v_user from public.app_user u where lower(u.email) = v_email and u.is_active;
  select au.encrypted_password into v_hash from auth.users au
  where au.id = v_user.auth_user_id and (au.banned_until is null or au.banned_until < now());

  if v_user.auth_user_id is null or v_hash is null or p_password is null
     or extensions.crypt(p_password, v_hash) <> v_hash then
    insert into private.attendance_tablet_unlock_attempt (branch_id, email, succeeded) values (v_branch_id, v_email, false);
    return jsonb_build_object('ok', false, 'error', 'Wrong email or password.');
  end if;

  if not (
    v_user.role in ('tafi_admin', 'super_admin')
    or (v_user.role in ('branch_admin', 'store_manager') and v_user.branch_id = v_branch_id)
  ) then
    insert into private.attendance_tablet_unlock_attempt (branch_id, email, succeeded) values (v_branch_id, v_email, false);
    return jsonb_build_object('ok', false, 'error',
      'Only the Branch Admin or Store Manager of this branch, TAFI Admin or Super Admin can unlock this tablet.');
  end if;

  insert into private.attendance_tablet_unlock_attempt (branch_id, email, succeeded) values (v_branch_id, v_email, true);
  -- One live unlock per branch at a time.
  update private.attendance_tablet_unlock set revoked_at = now()
  where branch_id = v_branch_id and revoked_at is null and expires_at > now();
  insert into private.attendance_tablet_unlock (branch_id, approver_auth_id, approver_name, approver_role, approver_profile_id, expires_at)
  values (v_branch_id, v_user.auth_user_id, v_user.full_name, v_user.role, v_user.profile_id, v_expires)
  returning token into v_token;

  return jsonb_build_object('ok', true, 'token', v_token, 'name', v_user.full_name,
    'role', v_user.role, 'expires_at', v_expires);
end;
$$;

create function public.attendance_tablet_lock(p_session_token uuid, p_unlock uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
begin
  update private.attendance_tablet_unlock set revoked_at = now()
  where token = p_unlock and branch_id = v_branch_id and revoked_at is null;
end;
$$;

-- Save (or replace) one face profile: slot 1 = everyday look, slot 2 = alternate look.
create function public.attendance_tablet_save_face(
  p_session_token uuid, p_unlock uuid, p_employee_code text, p_profile_slot smallint, p_embedding jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_unlock private.attendance_tablet_unlock := private.attendance_tablet_require_unlock(v_branch_id, p_unlock);
  v_employee_id uuid;
begin
  if p_profile_slot not in (1, 2) then
    raise exception 'Choose face profile 1 or 2' using errcode = '22023';
  end if;
  if jsonb_typeof(p_embedding) is distinct from 'array'
     or jsonb_array_length(p_embedding) < 16 or jsonb_array_length(p_embedding) > 2048
     or exists (select 1 from jsonb_array_elements(p_embedding) as el(v) where jsonb_typeof(el.v) <> 'number') then
    raise exception 'A valid face template is required' using errcode = '22023';
  end if;

  select e.id into v_employee_id from public.employee e
  where e.branch_id = v_branch_id and e.employee_code = trim(p_employee_code) and e.employment_status = 'active';
  if v_employee_id is null then
    raise exception 'Active employee was not found in this branch' using errcode = '22023';
  end if;

  insert into public.branch_employee_face_template (
    branch_id, employee_id, profile_slot, embedding, consented_at,
    consented_by_branch_admin_id, consented_by_tafi_admin_id, enrolled_at
  )
  values (
    v_branch_id, v_employee_id, p_profile_slot, p_embedding, now(),
    case when v_unlock.approver_role = 'branch_admin' then v_unlock.approver_profile_id end,
    case when v_unlock.approver_role = 'tafi_admin' then v_unlock.approver_profile_id end,
    now()
  )
  on conflict (branch_id, employee_id, profile_slot) do update
  set embedding = excluded.embedding,
    consented_at = now(),
    consented_by_branch_admin_id = excluded.consented_by_branch_admin_id,
    consented_by_tafi_admin_id = excluded.consented_by_tafi_admin_id,
    enrolled_at = now();
  return true;
end;
$$;

-- Remove an employee's face profiles (one slot, or all with null).
create function public.attendance_tablet_delete_face(
  p_session_token uuid, p_unlock uuid, p_employee_code text, p_profile_slot smallint default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_count integer;
begin
  perform private.attendance_tablet_require_unlock(v_branch_id, p_unlock);
  delete from public.branch_employee_face_template t
  using public.employee e
  where t.employee_id = e.id and t.branch_id = v_branch_id and e.branch_id = v_branch_id
    and e.employee_code = trim(p_employee_code)
    and (p_profile_slot is null or t.profile_slot = p_profile_slot);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The attendance tablet account may call these.
insert into private.device_scope_rpc (scope, rpc_name) values
  ('attendance', 'attendance_tablet_roster'),
  ('attendance', 'attendance_tablet_unlock'),
  ('attendance', 'attendance_tablet_lock'),
  ('attendance', 'attendance_tablet_save_face'),
  ('attendance', 'attendance_tablet_delete_face');

revoke all on function public.attendance_tablet_roster(uuid) from public, anon;
revoke all on function public.attendance_tablet_unlock(uuid, text, text) from public, anon;
revoke all on function public.attendance_tablet_lock(uuid, uuid) from public, anon;
revoke all on function public.attendance_tablet_save_face(uuid, uuid, text, smallint, jsonb) from public, anon;
revoke all on function public.attendance_tablet_delete_face(uuid, uuid, text, smallint) from public, anon;
grant execute on function public.attendance_tablet_roster(uuid) to authenticated;
grant execute on function public.attendance_tablet_unlock(uuid, text, text) to authenticated;
grant execute on function public.attendance_tablet_lock(uuid, uuid) to authenticated;
grant execute on function public.attendance_tablet_save_face(uuid, uuid, text, smallint, jsonb) to authenticated;
grant execute on function public.attendance_tablet_delete_face(uuid, uuid, text, smallint) to authenticated;
