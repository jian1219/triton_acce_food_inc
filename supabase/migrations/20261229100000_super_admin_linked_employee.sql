-- A Super Admin account can be linked to its own employee record (My Info), like the Accountant, so
-- the Control Center shows their own profile, attendance, payslip, cash advance and leave.
-- The Super Admin still approves nothing: their requests go through the normal approvers.

alter table public.app_user drop constraint app_user_employee_required;
alter table public.app_user add constraint app_user_employee_required check (
  (role <> 'employee' or employee_id is not null)
  and (employee_id is null or role in ('employee', 'store_manager', 'branch_admin', 'tafi_admin', 'accountant', 'super_admin'))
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

-- The linked record, phone attendance and announcements.
select pg_temp.patch_function(
  'private.current_employee()',
  $q$array['employee', 'store_manager', 'branch_admin', 'tafi_admin', 'accountant']$q$,
  $q$array['employee', 'store_manager', 'branch_admin', 'tafi_admin', 'accountant', 'super_admin']$q$
);
select pg_temp.patch_function(
  'private.phone_attendance_employee()',
  $q$array['employee', 'branch_admin', 'store_manager', 'tafi_admin', 'accountant']$q$,
  $q$array['employee', 'branch_admin', 'store_manager', 'tafi_admin', 'accountant', 'super_admin']$q$
);
select pg_temp.patch_function(
  'public.app_list_announcements(integer)',
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner', 'accountant']$q$,
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner', 'accountant', 'super_admin']$q$
);
select pg_temp.patch_function(
  'public.app_get_announcement_attachment(uuid)',
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner', 'accountant']$q$,
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner', 'accountant', 'super_admin']$q$
);

-- Forms and receipts: their own requests only. The request lists already let the Super Admin through.
select pg_temp.patch_function(
  'public.wf_get_cash_advance_form(uuid)',
  $q$  if (v_user.role in ('employee', 'accountant') and$q$,
  $q$  if (v_user.role in ('employee', 'accountant', 'super_admin') and$q$
);
select pg_temp.patch_function(
  'public.wf_get_cash_advance_form(uuid)',
  $q$not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner', 'accountant')$q$,
  $q$not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner', 'accountant', 'super_admin')$q$
);
select pg_temp.patch_function(
  'public.wf_get_leave_form(uuid)',
  $q$  if (v_user.role in ('employee', 'accountant') and$q$,
  $q$  if (v_user.role in ('employee', 'accountant', 'super_admin') and$q$
);
select pg_temp.patch_function(
  'public.wf_get_leave_form(uuid)',
  $q$not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner', 'accountant')$q$,
  $q$not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner', 'accountant', 'super_admin')$q$
);

-- Linking, when adding or editing the account.
select pg_temp.patch_function(
  'public.sa_create_account(public.app_role, text, text, text, uuid, uuid)',
  $q$p_role in ('store_manager', 'branch_admin', 'tafi_admin', 'accountant') and p_employee_id is not null$q$,
  $q$p_role in ('store_manager', 'branch_admin', 'tafi_admin', 'accountant', 'super_admin') and p_employee_id is not null$q$
);
select pg_temp.patch_function(
  'public.sa_link_account_employee(uuid, uuid)',
  $q$v_user.role not in ('store_manager', 'branch_admin', 'tafi_admin', 'accountant')$q$,
  $q$v_user.role not in ('store_manager', 'branch_admin', 'tafi_admin', 'accountant', 'super_admin')$q$
);
select pg_temp.patch_function(
  'public.sa_link_account_employee(uuid, uuid)',
  $q$Only Store Manager, Branch Admin, TAFI Admin and Accountant accounts$q$,
  $q$Only Store Manager, Branch Admin, TAFI Admin, Accountant and Super Admin accounts$q$
);
