-- A Store Manager account can be linked to the manager's own employee record.
--
-- * Super Admin picks the employee when creating (or editing) a Store Manager account; the name,
--   email and branch are filled from the employee list.
-- * The linked Store Manager uses the employee functions (emp_*) for their own profile, payslip,
--   cash advance and leave, so they do not need a separate Employee account. One employee has at
--   most one account (unique app_user.employee_id), so it is one or the other.
-- * Nobody approves their own request: when the request belongs to the Store Manager, the Owner
--   acts at the Store Manager step instead.

-- ---------------------------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------------------------

alter table public.app_user drop constraint app_user_employee_required;
alter table public.app_user add constraint app_user_employee_required check (
  (role <> 'employee' or employee_id is not null)
  and (employee_id is null or role in ('employee', 'store_manager'))
);

-- Only Employee accounts follow the employee's branch; a Store Manager keeps the branch they manage.
create or replace function private.sync_employee_account_branch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.app_user set branch_id = new.branch_id, updated_at = now()
  where employee_id = new.id and role = 'employee' and branch_id is distinct from new.branch_id;
  return new;
end;
$$;

-- The employee row of the signed-in Employee account, or of a Store Manager linked to one.
create or replace function private.current_employee()
returns public.employee
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_employee public.employee;
begin
  v_user := private.current_app_user(array['employee', 'store_manager']::public.app_role[]);
  if v_user.employee_id is null then
    raise exception 'Your account is not linked to an employee record. Ask the Super Admin to link it.' using errcode = '42501';
  end if;
  select * into v_employee from public.employee where id = v_user.employee_id;
  if not found or v_employee.employment_status <> 'active' then
    raise exception 'Your employee record is not active. Contact your Branch Admin.' using errcode = '42501';
  end if;
  return v_employee;
end;
$$;

-- Replace one exact piece of a function body (line endings follow the stored body).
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

-- Store Manager accounts may be created for an employee (optional, branch stays the one chosen).
select pg_temp.patch_function(
  'public.sa_create_account(public.app_role, text, text, text, uuid, uuid)',
  E'  else\n    p_employee_id := null;\n  end if;',
  E'  elsif p_role = ''store_manager'' and p_employee_id is not null then\n'
  || E'    select * into v_employee from public.employee where id = p_employee_id;\n'
  || E'    if not found then raise exception ''Employee not found'' using errcode = ''22023''; end if;\n'
  || E'    if exists (select 1 from public.app_user where employee_id = v_employee.id) then\n'
  || E'      raise exception ''This employee already has an account'' using errcode = ''23505'';\n'
  || E'    end if;\n'
  || E'    if v_name = '''' then v_name := v_employee.name; end if;\n'
  || E'  else\n    p_employee_id := null;\n  end if;'
);

-- Link (or unlink with null) the employee record of a Store Manager account.
create function public.sa_link_account_employee(p_user uuid, p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
begin
  perform private.require_super_admin();
  select * into v_user from public.app_user where auth_user_id = p_user for update;
  if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
  if v_user.role <> 'store_manager' then
    raise exception 'Only Store Manager accounts can be linked to an employee here' using errcode = '22023';
  end if;
  if v_user.employee_id is not distinct from p_employee_id then return; end if;
  if p_employee_id is not null then
    if not exists (select 1 from public.employee where id = p_employee_id) then
      raise exception 'Employee not found' using errcode = '22023';
    end if;
    if exists (select 1 from public.app_user where employee_id = p_employee_id and auth_user_id <> p_user) then
      raise exception 'This employee already has an account. Remove that account first.' using errcode = '23505';
    end if;
  end if;
  update public.app_user set employee_id = p_employee_id, updated_at = now() where auth_user_id = p_user;
  perform private.audit('account_updated', p_user, v_user.email,
    jsonb_build_object('old_employee_id', v_user.employee_id, 'employee_id', p_employee_id));
end;
$$;

-- Employee list for the account pickers, now with the role of the linked account.
drop function public.sa_list_employees();
create function public.sa_list_employees()
returns table (
  employee_id uuid, employee_code text, employee_name text, employee_position text,
  branch_id uuid, branch_name text, employment_status text, employee_email text,
  account_user_id uuid, account_email text, account_role text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select e.id, e.employee_code, e.name, e.position, e.branch_id, b.name, e.employment_status, e.email,
    u.auth_user_id, u.email, u.role::text
  from public.employee e
  join public.branch b on b.id = e.branch_id
  left join public.app_user u on u.employee_id = e.id
  order by b.name, e.name;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Approvals: no one approves their own request
-- ---------------------------------------------------------------------------------------------

-- May this account act at the Store Manager step of a request by this employee?
-- The Store Manager may, unless it is their own request; the Owner may when the employee is a Store Manager.
create function private.wf_can_act_as_manager(p_user public.app_user, p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_user.role
    when 'store_manager' then p_user.employee_id is null or p_employee_id is null or p_user.employee_id <> p_employee_id
    when 'owner' then p_employee_id is not null and exists (
      select 1 from public.app_user u where u.role = 'store_manager' and u.employee_id = p_employee_id
    )
    else false
  end
$$;

create function private.wf_leave_employee_id(p_branch_id uuid, p_employee_code text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.employee where branch_id = p_branch_id and employee_code = p_employee_code limit 1
$$;

revoke all on function private.wf_can_act_as_manager(public.app_user, uuid) from public, anon, authenticated;
revoke all on function private.wf_leave_employee_id(uuid, text) from public, anon, authenticated;

-- Employees who are Store Managers (so the Owner can act for them), and which one is the caller.
create function public.wf_store_manager_employees()
returns table (employee_id uuid, is_me boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
begin
  v_user := private.current_app_user(array['branch_admin', 'store_manager', 'tafi_admin', 'owner']::public.app_role[]);
  return query
  select u.employee_id, u.auth_user_id = v_user.auth_user_id
  from public.app_user u
  where u.role = 'store_manager' and u.employee_id is not null;
end;
$$;

-- Cash advance
select pg_temp.patch_function(
  'public.wf_cash_advance_action(uuid, text, text)',
  E'  if v_user.role in (''branch_admin'', ''store_manager'') and v_user.branch_id <> v_request.branch_id then',
  E'  if v_user.role in (''branch_admin'', ''store_manager'') and v_user.branch_id <> v_request.branch_id\n'
  || E'     and v_user.employee_id is distinct from v_request.employee_id then'
);
select pg_temp.patch_function(
  'public.wf_cash_advance_action(uuid, text, text)',
  E'    if v_user.role <> ''store_manager'' then raise exception ''Only the Store Manager approves cash advances'' using errcode = ''42501''; end if;',
  E'    if v_user.role = ''store_manager'' and v_user.employee_id = v_request.employee_id then\n'
  || E'      raise exception ''You cannot approve your own cash advance. The Owner approves it instead.'' using errcode = ''42501'';\n'
  || E'    end if;\n'
  || E'    if not private.wf_can_act_as_manager(v_user, v_request.employee_id) then raise exception ''Only the Store Manager approves cash advances'' using errcode = ''42501''; end if;'
);
select pg_temp.patch_function(
  'public.wf_cash_advance_action(uuid, text, text)',
  E'(v_user.role = ''store_manager'' and v_request.status = ''prepared'')',
  E'(v_request.status = ''prepared'' and private.wf_can_act_as_manager(v_user, v_request.employee_id))'
);
select pg_temp.patch_function(
  'public.wf_cash_advance_action(uuid, text, text)',
  E'if v_user.role <> ''employee'' then raise exception ''Only the employee can cancel the request''',
  E'if v_user.employee_id is distinct from v_request.employee_id then raise exception ''Only the employee can cancel the request'''
);
select pg_temp.patch_function(
  'public.wf_get_cash_advance_form(uuid)',
  E'     or (v_user.role in (''branch_admin'', ''store_manager'') and v_user.branch_id <> v_request.branch_id)',
  E'     or (v_user.role in (''branch_admin'', ''store_manager'') and v_user.branch_id <> v_request.branch_id\n'
  || E'         and v_user.employee_id is distinct from v_request.employee_id)'
);

-- Leave
select pg_temp.patch_function(
  'public.wf_leave_action(uuid, text, text)',
  E'  if v_user.role in (''branch_admin'', ''store_manager'') and v_user.branch_id <> v_request.branch_id then',
  E'  if v_user.role in (''branch_admin'', ''store_manager'') and v_user.branch_id <> v_request.branch_id\n'
  || E'     and not (p_action = ''cancel'' and v_user.employee_id is not null and v_user.employee_id = v_request.requested_by_employee_id) then'
);
select pg_temp.patch_function(
  'public.wf_leave_action(uuid, text, text)',
  E'    if not (v_user.role = ''employee'' and v_user.employee_id = v_request.requested_by_employee_id) then',
  E'    if not (v_user.employee_id is not null and v_user.employee_id = v_request.requested_by_employee_id) then'
);
select pg_temp.patch_function(
  'public.wf_leave_action(uuid, text, text)',
  E'  if v_user.role <> v_expected_role then',
  E'  if v_expected_role = ''store_manager'' and v_user.role = ''store_manager'' and v_user.employee_id is not null\n'
  || E'     and v_user.employee_id = private.wf_leave_employee_id(v_request.branch_id, v_request.employee_code) then\n'
  || E'    raise exception ''You cannot approve your own leave request. The Owner approves it instead.'' using errcode = ''42501'';\n'
  || E'  end if;\n'
  || E'  if (case when v_expected_role = ''store_manager''\n'
  || E'        then not private.wf_can_act_as_manager(v_user, private.wf_leave_employee_id(v_request.branch_id, v_request.employee_code))\n'
  || E'        else v_user.role <> v_expected_role end) then'
);
select pg_temp.patch_function(
  'public.wf_get_leave_form(uuid)',
  E'     or (v_user.role in (''branch_admin'', ''store_manager'') and v_user.branch_id <> v_request.branch_id)',
  E'     or (v_user.role in (''branch_admin'', ''store_manager'') and v_user.branch_id <> v_request.branch_id\n'
  || E'         and v_user.employee_id is distinct from v_employee.id)'
);

revoke all on function public.sa_link_account_employee(uuid, uuid) from public, anon;
revoke all on function public.sa_list_employees() from public, anon;
revoke all on function public.wf_store_manager_employees() from public, anon;
grant execute on function public.sa_link_account_employee(uuid, uuid) to authenticated;
grant execute on function public.sa_list_employees() to authenticated;
grant execute on function public.wf_store_manager_employees() to authenticated;
