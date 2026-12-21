-- Phone face attendance from the TAFI Admin app too: a TAFI Admin linked to an employee record
-- scans with that record, under the same branch hours the Super Admin sets.
create or replace function private.phone_attendance_employee()
returns public.employee
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.current_app_user(
    array['employee', 'branch_admin', 'store_manager', 'tafi_admin']::public.app_role[]);
  v_employee public.employee;
begin
  select * into v_employee from public.employee e
  where e.id = v_user.employee_id and e.employment_status = 'active';
  if not found then
    raise exception 'Your account is not linked to an active employee record. Ask the Super Admin.' using errcode = '42501';
  end if;
  return v_employee;
end;
$$;
revoke all on function private.phone_attendance_employee() from public, anon, authenticated;
