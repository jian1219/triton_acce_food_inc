-- Super Admin can start face enrollment on a branch's attendance tablet remotely.
--
-- Uses the existing tablet enrollment request flow: the tablet already asks for requests every
-- 10 seconds (branch_admin_poll_facial_enrollment_request), shows an alert, and the employee taps
-- Start to enroll. These functions only let the Super Admin send, watch and cancel that request.
--
-- * sa_list_face_enrollment(branch): active employees of the branch and how many looks each has.
-- * sa_tablet_enrollment_status(branch): whether the tablet is online and the latest request.
-- * sa_create_facial_enrollment_request(branch, employee, consent, slot): sends the request.
--   Slot NULL picks the first empty look (1, then 2); a full employee redoes look 2.
-- * sa_cancel_facial_enrollment_request(request): cancels a request that has not finished.
-- Every send and cancel is written to the Super Admin audit log.

create or replace function public.sa_list_face_enrollment(p_branch_id uuid)
returns table (employee_code text, employee_name text, employee_position text, profile_count integer)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  perform private.require_super_admin();
  return query
  select e.employee_code, e.name::text, e.position::text,
    (select count(*)::integer from public.branch_employee_face_template t
      where t.employee_id = e.id and t.branch_id = e.branch_id)
  from public.employee as e
  where e.branch_id = p_branch_id
    and e.employment_status = 'active'
  order by e.name, e.employee_code;
end;
$$;

create or replace function public.sa_tablet_enrollment_status(p_branch_id uuid)
returns table (
  tablet_online boolean,
  tablet_last_seen_at timestamptz,
  request_id uuid,
  employee_code text,
  employee_name text,
  profile_slot smallint,
  status text,
  created_at timestamptz,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_last_seen timestamptz;
begin
  perform private.require_super_admin();

  select presence.last_seen_at
  into v_last_seen
  from public.branch_facial_tablet_presence as presence
  where presence.branch_id = p_branch_id;

  return query
  select coalesce(v_last_seen > now() - interval '20 seconds', false),
    v_last_seen,
    r.id, r.employee_code, e.name::text, r.profile_slot,
    case when r.status in ('pending', 'claimed') and r.expires_at <= now() then 'expired' else r.status end,
    r.created_at, r.expires_at
  from (select 1) as anchor
  left join lateral (
    select request.*
    from public.branch_facial_tablet_enrollment_request as request
    where request.branch_id = p_branch_id
      and request.created_at > now() - interval '30 minutes'
    order by request.created_at desc
    limit 1
  ) as r on true
  left join public.employee as e on e.id = r.employee_id;
end;
$$;

create or replace function public.sa_create_facial_enrollment_request(
  p_branch_id uuid,
  p_employee_code text,
  p_consent boolean,
  p_profile_slot smallint default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_employee_id uuid;
  v_request_id uuid;
  v_profile_slot smallint := p_profile_slot;
begin
  perform private.require_super_admin();

  if p_branch_id is null
    or not exists (select 1 from public.branch where id = p_branch_id) then
    raise exception 'Choose a valid branch';
  end if;
  if p_consent is distinct from true then
    raise exception 'Confirm that the employee has agreed to face enrollment';
  end if;
  if p_employee_code is null or length(trim(p_employee_code)) = 0 then
    raise exception 'Select an active employee before requesting tablet enrollment';
  end if;
  if v_profile_slot is not null and v_profile_slot not in (1, 2) then
    raise exception 'Choose look 1 or look 2';
  end if;

  select employee.id
  into v_employee_id
  from public.employee
  where employee.branch_id = p_branch_id
    and employee.employee_code = trim(p_employee_code)
    and employee.employment_status = 'active';
  if not found then
    raise exception 'Active employee was not found in this branch';
  end if;

  perform 1 from public.branch where id = p_branch_id for update;

  if v_profile_slot is null then
    select candidate.profile_slot
    into v_profile_slot
    from (values (1::smallint), (2::smallint)) as candidate(profile_slot)
    where not exists (
      select 1
      from public.branch_employee_face_template as template
      where template.branch_id = p_branch_id
        and template.employee_id = v_employee_id
        and template.profile_slot = candidate.profile_slot
    )
    order by candidate.profile_slot
    limit 1;
    if not found then
      v_profile_slot := 2;
    end if;
  end if;

  if not exists (
    select 1
    from public.branch_facial_tablet_presence as presence
    where presence.branch_id = p_branch_id
      and presence.last_seen_at > now() - interval '20 seconds'
  ) then
    raise exception 'The attendance tablet of this branch is not online. Open it, then try again';
  end if;

  update public.branch_facial_tablet_enrollment_request as request
  set status = 'expired',
    expired_at = now()
  where request.branch_id = p_branch_id
    and request.status in ('pending', 'claimed')
    and request.expires_at <= now();

  if exists (
    select 1
    from public.branch_facial_tablet_enrollment_request as request
    where request.branch_id = p_branch_id
      and request.status = 'claimed'
  ) then
    raise exception 'An enrollment is already open on the tablet. Wait for it to finish or cancel it first';
  end if;

  update public.branch_facial_tablet_enrollment_request as request
  set status = 'cancelled',
    cancelled_at = now()
  where request.branch_id = p_branch_id
    and request.status = 'pending';

  insert into public.branch_facial_tablet_enrollment_request (
    branch_id, employee_id, employee_code, profile_slot, consented_at
  )
  values (p_branch_id, v_employee_id, trim(p_employee_code), v_profile_slot, now())
  returning id into v_request_id;

  perform private.audit('face_enrollment_requested', v_employee_id, trim(p_employee_code), jsonb_build_object(
    'branch_id', p_branch_id,
    'request_id', v_request_id,
    'profile_slot', v_profile_slot
  ));

  return v_request_id;
end;
$$;

create or replace function public.sa_cancel_facial_enrollment_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_request public.branch_facial_tablet_enrollment_request%rowtype;
begin
  perform private.require_super_admin();

  update public.branch_facial_tablet_enrollment_request as request
  set status = 'cancelled',
    cancelled_at = now()
  where request.id = p_request_id
    and request.status in ('pending', 'claimed')
  returning request.* into v_request;
  if not found then
    return false;
  end if;

  perform private.audit('face_enrollment_cancelled', v_request.employee_id, v_request.employee_code, jsonb_build_object(
    'branch_id', v_request.branch_id,
    'request_id', v_request.id
  ));
  return true;
end;
$$;

revoke all on function public.sa_list_face_enrollment(uuid) from public, anon;
revoke all on function public.sa_tablet_enrollment_status(uuid) from public, anon;
revoke all on function public.sa_create_facial_enrollment_request(uuid, text, boolean, smallint) from public, anon;
revoke all on function public.sa_cancel_facial_enrollment_request(uuid) from public, anon;
grant execute on function public.sa_list_face_enrollment(uuid) to authenticated;
grant execute on function public.sa_tablet_enrollment_status(uuid) to authenticated;
grant execute on function public.sa_create_facial_enrollment_request(uuid, text, boolean, smallint) to authenticated;
grant execute on function public.sa_cancel_facial_enrollment_request(uuid) to authenticated;
