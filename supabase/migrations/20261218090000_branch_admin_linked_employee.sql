-- A Branch Admin account can be linked to the admin's own employee record, like a Store Manager.
--
-- * Super Admin picks the employee when creating (or editing) a Branch Admin account.
-- * The linked Branch Admin uses the employee functions (emp_*) for their own profile, payslip,
--   attendance, cash advance and leave from the "Me" tab of the Branch Admin phone app, so they
--   do not need a separate Employee account (one employee has at most one account).
-- * Their requests follow the normal flow: the Branch Admin prepares, the Store Manager approves.

alter table public.app_user drop constraint app_user_employee_required;
alter table public.app_user add constraint app_user_employee_required check (
  (role <> 'employee' or employee_id is not null)
  and (employee_id is null or role in ('employee', 'store_manager', 'branch_admin'))
);

-- The employee row of the signed-in Employee account, or of a Store Manager / Branch Admin linked to one.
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
  v_user := private.current_app_user(array['employee', 'store_manager', 'branch_admin']::public.app_role[]);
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

-- Branch Admin accounts may be created for an employee too (optional).
select pg_temp.patch_function(
  'public.sa_create_account(public.app_role, text, text, text, uuid, uuid)',
  E'  elsif p_role = ''store_manager'' and p_employee_id is not null then',
  E'  elsif p_role in (''store_manager'', ''branch_admin'') and p_employee_id is not null then'
);

-- Link (or unlink with null) the employee record of a Store Manager or Branch Admin account.
create or replace function public.sa_link_account_employee(p_user uuid, p_employee_id uuid)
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
  if v_user.role not in ('store_manager', 'branch_admin') then
    raise exception 'Only Store Manager and Branch Admin accounts can be linked to an employee here' using errcode = '22023';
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

revoke all on function public.sa_link_account_employee(uuid, uuid) from public, anon;
grant execute on function public.sa_link_account_employee(uuid, uuid) to authenticated;
