-- An Accountant account can be linked to the accountant's own employee record (My Info), like the
-- Store Manager, Branch Admin and TAFI Admin. The Accountant dashboard then shows their own
-- profile, attendance, payslip, cash advance and leave, so they need no separate Employee account.
-- An Accountant approves nothing, so the request lists and forms only ever give them their own.

alter table public.app_user drop constraint app_user_employee_required;
alter table public.app_user add constraint app_user_employee_required check (
  (role <> 'employee' or employee_id is not null)
  and (employee_id is null or role in ('employee', 'store_manager', 'branch_admin', 'tafi_admin', 'accountant'))
);

create function pg_temp.patch_function(p_signature text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_definition text := pg_get_functiondef(p_signature::regprocedure);
  v_nl text := case when position(chr(13) || chr(10) in v_definition) > 0 then chr(13) || chr(10) else chr(10) end;
  v_old text := replace(p_old, chr(10), v_nl);
  v_new text := replace(p_new, chr(10), v_nl);
  v_count integer;
begin
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception '% matched % times instead of once: %', p_signature, v_count, left(p_old, 80);
  end if;
  execute replace(v_definition, v_old, v_new);
end;
$$;

-- The linked record: every emp_* function of My Info goes through this.
select pg_temp.patch_function(
  'private.current_employee()',
  $q$array['employee', 'store_manager', 'branch_admin', 'tafi_admin']$q$,
  $q$array['employee', 'store_manager', 'branch_admin', 'tafi_admin', 'accountant']$q$
);

-- Phone face attendance and announcements on the My Info summary. A linked accountant has no
-- Employee account to use them from.
select pg_temp.patch_function(
  'private.phone_attendance_employee()',
  $q$array['employee', 'branch_admin', 'store_manager', 'tafi_admin']$q$,
  $q$array['employee', 'branch_admin', 'store_manager', 'tafi_admin', 'accountant']$q$
);
select pg_temp.patch_function(
  'public.app_list_announcements(integer)',
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner']$q$,
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner', 'accountant']$q$
);
select pg_temp.patch_function(
  'public.app_get_announcement_attachment(uuid)',
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner']$q$,
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner', 'accountant']$q$
);

-- Request lists: own requests only. current_employee() stops an account that is not linked, which
-- would otherwise have no employee to filter by and see everyone's.
select pg_temp.patch_function(
  'public.wf_list_cash_advance_requests(uuid, text)',
  $q$    v_employee_id := v_user.employee_id;
  else$q$,
  $q$    v_employee_id := v_user.employee_id;
  elsif v_user.role = 'accountant' then
    v_employee_id := (private.current_employee()).id;
  else$q$
);
select pg_temp.patch_function(
  'public.wf_list_leave_requests(uuid, text)',
  $q$    select * into v_employee from public.employee emp where emp.id = v_user.employee_id;
  else$q$,
  $q$    select * into v_employee from public.employee emp where emp.id = v_user.employee_id;
  elsif v_user.role = 'accountant' then
    v_employee := private.current_employee();
  else$q$
);

-- Forms and receipts: own requests only.
select pg_temp.patch_function(
  'public.wf_get_cash_advance_form(uuid)',
  $q$  if (v_user.role = 'employee' and v_user.employee_id <> v_request.employee_id)$q$,
  $q$  if (v_user.role in ('employee', 'accountant') and v_user.employee_id is distinct from v_request.employee_id)$q$
);
select pg_temp.patch_function(
  'public.wf_get_cash_advance_form(uuid)',
  $q$not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner')$q$,
  $q$not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner', 'accountant')$q$
);
select pg_temp.patch_function(
  'public.wf_get_leave_form(uuid)',
  $q$  if (v_user.role = 'employee' and v_user.employee_id <> v_employee.id)$q$,
  $q$  if (v_user.role in ('employee', 'accountant') and v_user.employee_id is distinct from v_employee.id)$q$
);
select pg_temp.patch_function(
  'public.wf_get_leave_form(uuid)',
  $q$not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner')$q$,
  $q$not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner', 'accountant')$q$
);

-- The Super Admin links the account, when adding or editing it.
select pg_temp.patch_function(
  'public.sa_create_account(public.app_role, text, text, text, uuid, uuid)',
  $q$  elsif p_role in ('store_manager', 'branch_admin', 'tafi_admin') and p_employee_id is not null then$q$,
  $q$  elsif p_role in ('store_manager', 'branch_admin', 'tafi_admin', 'accountant') and p_employee_id is not null then$q$
);
select pg_temp.patch_function(
  'public.sa_link_account_employee(uuid, uuid)',
  $q$  if v_user.role not in ('store_manager', 'branch_admin', 'tafi_admin') then
    raise exception 'Only Store Manager, Branch Admin and TAFI Admin accounts can be linked to an employee here' using errcode = '22023';$q$,
  $q$  if v_user.role not in ('store_manager', 'branch_admin', 'tafi_admin', 'accountant') then
    raise exception 'Only Store Manager, Branch Admin, TAFI Admin and Accountant accounts can be linked to an employee here' using errcode = '22023';$q$
);
