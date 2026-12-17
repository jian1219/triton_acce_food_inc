-- Super Admin can delete an employee's face enrollment (one look or all of it).
--
-- * sa_delete_face_enrollment(branch, employee, slot): slot 1 or 2 deletes that look; NULL deletes
--   every look. The employee then has to be enrolled again before the tablet recognizes them.
-- * Whenever a look's face template is deleted (here, or from the tablet's Manager menu), its
--   enrollment photo is deleted too. When no look is left, the learned daily looks are already
--   removed by the existing trigger (face_template_reset_learning).
-- * Attendance records and scan photos are not touched.
-- * Each delete is written to the Super Admin audit log.

create or replace function private.face_template_delete_photo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.branch_employee_face_photo ph
  where ph.branch_id = old.branch_id
    and ph.employee_id = old.employee_id
    and ph.profile_slot = old.profile_slot;
  return old;
end;
$$;

drop trigger if exists branch_employee_face_template_delete_photo on public.branch_employee_face_template;
create trigger branch_employee_face_template_delete_photo
after delete on public.branch_employee_face_template
for each row execute function private.face_template_delete_photo();

revoke all on function private.face_template_delete_photo() from public, anon, authenticated;

create or replace function public.sa_delete_face_enrollment(
  p_branch_id uuid,
  p_employee_code text,
  p_profile_slot smallint default null
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_employee_id uuid;
  v_count integer;
begin
  perform private.require_super_admin();

  if p_profile_slot is not null and p_profile_slot not in (1, 2) then
    raise exception 'Choose look 1, look 2 or all looks';
  end if;

  select e.id
  into v_employee_id
  from public.employee e
  where e.branch_id = p_branch_id
    and e.employee_code = trim(p_employee_code);
  if not found then
    raise exception 'Employee was not found in this branch';
  end if;

  delete from public.branch_employee_face_template t
  where t.branch_id = p_branch_id
    and t.employee_id = v_employee_id
    and (p_profile_slot is null or t.profile_slot = p_profile_slot);
  get diagnostics v_count = row_count;

  -- Photos left over without a template (for example from before this trigger existed).
  delete from public.branch_employee_face_photo ph
  where ph.branch_id = p_branch_id
    and ph.employee_id = v_employee_id
    and (p_profile_slot is null or ph.profile_slot = p_profile_slot);

  if v_count > 0 then
    perform private.audit('face_enrollment_deleted', v_employee_id, trim(p_employee_code), jsonb_build_object(
      'branch_id', p_branch_id,
      'profile_slot', p_profile_slot,
      'looks_deleted', v_count
    ));
  end if;

  return v_count;
end;
$$;

revoke all on function public.sa_delete_face_enrollment(uuid, text, smallint) from public, anon;
grant execute on function public.sa_delete_face_enrollment(uuid, text, smallint) to authenticated;
