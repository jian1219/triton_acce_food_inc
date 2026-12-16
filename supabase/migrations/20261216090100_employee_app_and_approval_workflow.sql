-- Employee phone app, Store Manager workspace and the request approval flow.
--
-- 1. Accounts. Super Admin creates Store Manager accounts (one branch) and Employee accounts
--    (linked to one row of public.employee). Both sign in with Supabase Auth like everyone else.
-- 2. Store Manager reads branch data through a branch session limited to a list of read-only
--    RPCs (scope 'store_manager'), the same mechanism the attendance tablet and scanner use.
-- 3. Cash advance requests (public.employee_app_cash_advance_request):
--      employee submits -> Branch Admin prepares -> Store Manager approves.
--    Approval creates the cash advance loan that payroll deducts from.
-- 4. Leave requests (public.branch_employee_leave_request), column approval_stage:
--      filed (employee) -> prepared (Branch Admin) -> certified (TAFI Admin)
--      -> manager_approved (Store Manager) -> decided (Owner accepts or denies).
--    A Branch Admin filing starts at 'prepared', a TAFI Admin filing at 'certified'.
--    Attendance is written only when the Owner accepts. Rows that existed before keep
--    approval_stage 'legacy' and their old behaviour.
-- 5. Employee app functions (emp_*) and request functions (wf_*) authorize from auth.uid().

-- ---------------------------------------------------------------------------------------------
-- 1. Accounts
-- ---------------------------------------------------------------------------------------------

alter table public.app_user
  add column employee_id uuid references public.employee (id) on delete cascade;
create unique index app_user_employee_key on public.app_user (employee_id) where employee_id is not null;

alter table public.app_user drop constraint app_user_branch_required;
alter table public.app_user add constraint app_user_branch_required check (
  (role in ('branch_admin', 'attendance_device', 'scanner_device', 'store_manager', 'employee')) = (branch_id is not null)
);
alter table public.app_user add constraint app_user_employee_required check (
  (role = 'employee') = (employee_id is not null)
);

-- An employee moved to another branch keeps one account; its branch follows the employee.
create function private.sync_employee_account_branch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.app_user set branch_id = new.branch_id, updated_at = now()
  where employee_id = new.id and branch_id is distinct from new.branch_id;
  return new;
end;
$$;
create trigger employee_sync_account_branch
  after update of branch_id on public.employee
  for each row execute function private.sync_employee_account_branch();

-- The signed-in, active account, limited to the given roles.
create function private.current_app_user(p_roles public.app_role[])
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
  where auth_user_id = auth.uid() and is_active and role = any (p_roles);
  if not found then
    raise exception 'Your account cannot do this' using errcode = '42501';
  end if;
  return v_user;
end;
$$;

-- The employee row of the signed-in employee account.
create function private.current_employee()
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
  v_user := private.current_app_user(array['employee']::public.app_role[]);
  select * into v_employee from public.employee where id = v_user.employee_id;
  if not found or v_employee.employment_status <> 'active' then
    raise exception 'Your employee record is not active. Contact your Branch Admin.' using errcode = '42501';
  end if;
  return v_employee;
end;
$$;

create function private.manila_today()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Manila')::date $$;

revoke all on function private.sync_employee_account_branch() from public, anon, authenticated;
revoke all on function private.current_app_user(public.app_role[]) from public, anon, authenticated;
revoke all on function private.current_employee() from public, anon, authenticated;
revoke all on function private.manila_today() from public, anon, authenticated;

-- Store Manager: read-only branch RPCs, through a session limited to scope 'store_manager'.
insert into private.device_scope_rpc (scope, rpc_name) values
  ('store_manager', 'branch_admin_list_employees'),
  ('store_manager', 'branch_admin_get_employee_photo'),
  ('store_manager', 'branch_admin_list_attendance'),
  ('store_manager', 'branch_admin_list_attendance_history'),
  ('store_manager', 'branch_admin_list_employee_documents'),
  ('store_manager', 'branch_admin_get_employee_document'),
  ('store_manager', 'branch_admin_list_tuna_products'),
  ('store_manager', 'branch_admin_list_tuna_consumption'),
  ('store_manager', 'branch_admin_list_employee_leave_credits'),
  ('store_manager', 'branch_admin_list_cash_advance_loans'),
  ('store_manager', 'branch_admin_list_cash_advance_payments'),
  ('store_manager', 'branch_admin_get_payroll_frequency')
on conflict do nothing;

create or replace function public.app_start_session(p_user_agent text default null)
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
  v_employee public.employee;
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

    when 'employee' then
      v_token := null;
      select * into v_employee from public.employee where id = v_user.employee_id;
      if not found or v_employee.employment_status <> 'active' then
        raise exception 'Your employee record is not active. Contact your Branch Admin.' using errcode = '42501';
      end if;
      select * into v_branch from public.branch where id = v_employee.branch_id;
      v_profile := jsonb_build_object(
        'employee_id', v_employee.id, 'employee_code', v_employee.employee_code,
        'employee_name', v_employee.name, 'employee_position', v_employee.position,
        'employee_email', v_user.email, 'branch_id', v_branch.id, 'branch_name', v_branch.name
      );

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

    else -- branch_admin, store_manager, attendance_device, scanner_device
      if v_branch.id is null then
        raise exception 'This account is not assigned to a branch' using errcode = '42501';
      end if;
      if v_user.role = 'branch_admin' then
        v_branch_admin_id := v_user.profile_id;
      else
        -- Devices and Store Managers act on behalf of the branch's first admin, limited to their scope's RPCs.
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
        case v_user.role
          when 'attendance_device' then 'attendance'
          when 'scanner_device' then 'scanner'
          when 'store_manager' then 'store_manager'
          else 'full'
        end,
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
    'branch_id', coalesce(v_branch.id, v_user.branch_id),
    'branch_name', v_branch.name,
    'profile', v_profile || jsonb_build_object('session_token', v_token, 'session_expires_at', v_expires)
  );
end;
$$;

-- Employees cannot change a password through the workspace (the Super Admin resets it);
-- they can, like everyone else except devices, through app_change_own_password.

drop function public.sa_create_account(public.app_role, text, text, text, uuid);

create function public.sa_create_account(
  p_role public.app_role, p_full_name text, p_email text, p_password text,
  p_branch_id uuid default null, p_employee_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_name text := trim(coalesce(p_full_name, ''));
  v_hash text;
  v_auth_id uuid;
  v_profile_id uuid;
  v_employee public.employee;
begin
  perform private.require_super_admin();

  if p_role = 'employee' then
    select * into v_employee from public.employee where id = p_employee_id;
    if not found then raise exception 'Choose the employee for this account' using errcode = '22023'; end if;
    if exists (select 1 from public.app_user where employee_id = v_employee.id) then
      raise exception 'This employee already has an account' using errcode = '23505';
    end if;
    p_branch_id := v_employee.branch_id;
    if v_name = '' then v_name := v_employee.name; end if;
  else
    p_employee_id := null;
  end if;

  if v_name = '' then raise exception 'Name is required' using errcode = '22023'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  perform private.check_password_strength(p_password);
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'An account with this email already exists' using errcode = '23505';
  end if;
  if p_role in ('branch_admin', 'attendance_device', 'scanner_device', 'store_manager', 'employee') then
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
        v_profile_id := null; -- devices, store managers and employees have no row in the legacy role tables
    end case;
  end if;

  insert into public.app_user (auth_user_id, role, profile_id, branch_id, employee_id, full_name, email, created_by)
  values (v_auth_id, p_role, v_profile_id, p_branch_id, p_employee_id, v_name, v_email, auth.uid());

  perform private.audit('account_created', v_auth_id, v_email, jsonb_build_object(
    'role', p_role, 'branch_id', p_branch_id, 'employee_id', p_employee_id,
    'linked_existing_profile', v_profile_id is not null
  ));
  return v_auth_id;
end;
$$;

create or replace function public.sa_update_account(p_user uuid, p_full_name text, p_email text, p_branch_id uuid default null)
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
  if v_user.role = 'employee' then
    -- An employee account always follows the employee's branch.
    select branch_id into p_branch_id from public.employee where id = v_user.employee_id;
  elsif v_user.role in ('branch_admin', 'attendance_device', 'scanner_device', 'store_manager') then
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

-- Employees the Super Admin can give an account to, and the account each already has.
create function public.sa_list_employees()
returns table (
  employee_id uuid, employee_code text, employee_name text, employee_position text,
  branch_id uuid, branch_name text, employment_status text, employee_email text,
  account_user_id uuid, account_email text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select e.id, e.employee_code, e.name, e.position, e.branch_id, b.name, e.employment_status, e.email,
    u.auth_user_id, u.email
  from public.employee e
  join public.branch b on b.id = e.branch_id
  left join public.app_user u on u.employee_id = e.id
  order by b.name, e.name;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Leave credit balance for one employee (same rules as the branch and TAFI leave pages)
-- ---------------------------------------------------------------------------------------------

create function private.leave_credit_summary(p_employee_id uuid)
returns table (
  employment_classification text, earned_credits numeric, manual_credits numeric,
  used_credits numeric, pending_credits numeric, balance numeric, available_balance numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with selected_employee as (
    select e.id, e.branch_id, e.employee_code, e.employment_classification
    from public.employee e where e.id = p_employee_id
  ),
  qualifying_months as (
    select date_trunc('month', a.attendance_date)::date
    from public.employee_attendance a
    where a.employee_id = p_employee_id and a.status in ('present', 'present_late')
    group by date_trunc('month', a.attendance_date)::date
    having count(distinct a.attendance_date) >=
      case when extract(month from min(a.attendance_date)) = 2 then 24 else 26 end
  ),
  earned as (select count(*)::numeric * 1.25 as days from qualifying_months),
  manual as (
    select coalesce(sum(adj.credit_days), 0) as days
    from public.branch_employee_leave_credit_adjustment adj
    join selected_employee e on e.branch_id = adj.branch_id and e.employee_code = adj.employee_code
  ),
  requests as (
    select coalesce(sum(r.credit_days) filter (where r.status = 'approved'), 0) as used_days,
      coalesce(sum(r.credit_days) filter (where r.status = 'pending'), 0) as pending_days
    from public.branch_employee_leave_request r
    join selected_employee e on e.branch_id = r.branch_id and e.employee_code = r.employee_code
  )
  select e.employment_classification,
    case when e.employment_classification = 'Regular' then earned.days else 0 end,
    case when e.employment_classification = 'Regular' then manual.days else 0 end,
    requests.used_days,
    requests.pending_days,
    greatest(case when e.employment_classification = 'Regular'
      then earned.days + manual.days - requests.used_days else 0 end, 0),
    greatest(case when e.employment_classification = 'Regular'
      then earned.days + manual.days - requests.used_days - requests.pending_days else 0 end, 0)
  from selected_employee e cross join earned cross join manual cross join requests;
$$;
revoke all on function private.leave_credit_summary(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Cash advance requests
-- ---------------------------------------------------------------------------------------------

alter table public.employee_app_cash_advance_request
  add column branch_id uuid references public.branch (id) on delete restrict,
  add column prepared_at timestamptz,
  add column prepared_by uuid references auth.users (id) on delete set null,
  add column prepared_by_name text,
  add column prepared_by_branch_admin_id uuid references public.branch_admin (id) on delete restrict,
  add column approved_at timestamptz,
  add column approved_by uuid references auth.users (id) on delete set null,
  add column approved_by_name text,
  add column rejected_at timestamptz,
  add column rejected_by uuid references auth.users (id) on delete set null,
  add column rejected_by_name text,
  add column rejection_reason text,
  add column rejected_stage text,
  add column remarks text;

update public.employee_app_cash_advance_request r
set branch_id = e.branch_id
from public.employee e
where e.id = r.employee_id and r.branch_id is null;

alter table public.employee_app_cash_advance_request alter column branch_id set not null;
alter table public.employee_app_cash_advance_request drop constraint employee_app_cash_advance_request_status_check;
alter table public.employee_app_cash_advance_request add constraint employee_app_cash_advance_request_status_check
  check (status in ('pending', 'prepared', 'approved', 'rejected', 'cancelled'));
create index employee_app_cash_advance_request_branch_idx
  on public.employee_app_cash_advance_request (branch_id, status, submitted_at desc);

-- CA numbers: CA-2026-0001, restarting each year.
create table private.cash_advance_number_counter (
  year integer primary key,
  last_number integer not null
);

create function private.next_cash_advance_number()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from private.manila_today())::integer;
  v_number integer;
  v_ca_no text;
begin
  loop
    insert into private.cash_advance_number_counter as c (year, last_number) values (v_year, 1)
    on conflict (year) do update set last_number = c.last_number + 1
    returning last_number into v_number;
    v_ca_no := format('CA-%s-%s', v_year, lpad(v_number::text, 4, '0'));
    exit when not exists (select 1 from public.employee_app_cash_advance_request where ca_no = v_ca_no);
  end loop;
  return v_ca_no;
end;
$$;
revoke all on function private.next_cash_advance_number() from public, anon, authenticated;

-- Branch the caller may see, or null for all branches. Raises for other roles.
create function private.wf_scope_branch(p_user public.app_user, p_branch_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user.role in ('branch_admin', 'store_manager') then
    return p_user.branch_id;
  elsif p_user.role in ('tafi_admin', 'owner') then
    return p_branch_id;
  end if;
  raise exception 'Your account cannot see these requests' using errcode = '42501';
end;
$$;
revoke all on function private.wf_scope_branch(public.app_user, uuid) from public, anon, authenticated;

create function public.emp_submit_cash_advance(p_amount numeric, p_purpose text, p_department text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.current_employee();
  v_id uuid;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'Enter an amount greater than zero' using errcode = '22023';
  end if;
  if nullif(trim(p_purpose), '') is null or length(trim(p_purpose)) > 2000 then
    raise exception 'Write the purpose of the cash advance' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.employee_app_cash_advance_request
    where employee_id = v_employee.id and status in ('pending', 'prepared')
  ) then
    raise exception 'You already have a cash advance request waiting for approval' using errcode = '23505';
  end if;

  insert into public.employee_app_cash_advance_request (
    employee_id, branch_id, payee, advance_date, ca_no, department, amount, purpose, status
  ) values (
    v_employee.id, v_employee.branch_id, v_employee.name, private.manila_today(),
    private.next_cash_advance_number(),
    left(coalesce(nullif(trim(p_department), ''), nullif(trim(v_employee.position), ''), 'Operations'), 100),
    round(p_amount, 2), trim(p_purpose), 'pending'
  )
  returning id into v_id;
  return v_id;
end;
$$;

create function public.wf_list_cash_advance_requests(p_branch_id uuid default null, p_status text default null)
returns table (
  id uuid, ca_no text, branch_id uuid, branch_name text, employee_id uuid, employee_code text,
  employee_name text, employee_position text, payee text, department text, purpose text, amount numeric,
  advance_date date, release_date date, status text, submitted_at timestamptz,
  prepared_at timestamptz, prepared_by_name text, approved_at timestamptz, approved_by_name text,
  rejected_at timestamptz, rejected_by_name text, rejection_reason text, rejected_stage text,
  loan_id uuid, loan_paid numeric, loan_balance numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_branch uuid;
  v_employee_id uuid;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;
  if v_user.role = 'employee' then
    v_employee_id := v_user.employee_id;
  else
    v_branch := private.wf_scope_branch(v_user, p_branch_id);
  end if;

  return query
  select r.id, r.ca_no, r.branch_id, b.name, e.id, e.employee_code, e.name, e.position,
    r.payee, r.department, r.purpose, r.amount, r.advance_date, r.release_date, r.status, r.submitted_at,
    r.prepared_at, r.prepared_by_name, r.approved_at, r.approved_by_name,
    r.rejected_at, r.rejected_by_name, r.rejection_reason, r.rejected_stage,
    r.approved_cash_advance_loan_id,
    paid.amount,
    case when loan.id is null then null else greatest(loan.advance_amount - coalesce(paid.amount, 0), 0) end
  from public.employee_app_cash_advance_request r
  join public.employee e on e.id = r.employee_id
  join public.branch b on b.id = r.branch_id
  left join public.branch_employee_cash_advance_loan loan on loan.id = r.approved_cash_advance_loan_id
  left join lateral (
    select coalesce(sum(p.amount), 0) as amount
    from public.branch_employee_cash_advance_payment p where p.advance_id = loan.id
  ) paid on loan.id is not null
  where (v_employee_id is null or r.employee_id = v_employee_id)
    and (v_branch is null or r.branch_id = v_branch)
    and (p_status is null or r.status = p_status)
  order by r.submitted_at desc;
end;
$$;

create function public.wf_cash_advance_action(p_request_id uuid, p_action text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_request public.employee_app_cash_advance_request;
  v_employee public.employee;
  v_loan_id uuid;
  v_note text := nullif(trim(p_note), '');
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;

  select * into v_request from public.employee_app_cash_advance_request where id = p_request_id for update;
  if not found then raise exception 'Cash advance request not found' using errcode = 'P0002'; end if;
  select * into v_employee from public.employee where id = v_request.employee_id;

  if v_user.role in ('branch_admin', 'store_manager') and v_user.branch_id <> v_request.branch_id then
    raise exception 'This request belongs to another branch' using errcode = '42501';
  end if;
  if v_user.role = 'employee' and v_user.employee_id <> v_request.employee_id then
    raise exception 'This is not your request' using errcode = '42501';
  end if;

  if p_action = 'prepare' then
    if v_user.role <> 'branch_admin' then raise exception 'Only the Branch Admin prepares cash advances' using errcode = '42501'; end if;
    if v_request.status <> 'pending' then raise exception 'This request was already prepared or closed' using errcode = '22023'; end if;
    update public.employee_app_cash_advance_request set
      status = 'prepared', prepared_at = now(), prepared_by = v_user.auth_user_id,
      prepared_by_name = v_user.full_name, prepared_by_branch_admin_id = v_user.profile_id,
      remarks = coalesce(v_note, remarks), updated_at = now()
    where id = v_request.id;
    perform private.audit('cash_advance_prepared', v_request.id, v_request.ca_no);
    return 'prepared';

  elsif p_action = 'approve' then
    if v_user.role <> 'store_manager' then raise exception 'Only the Store Manager approves cash advances' using errcode = '42501'; end if;
    if v_request.status <> 'prepared' then raise exception 'The Branch Admin must prepare this request first' using errcode = '22023'; end if;
    if v_employee.branch_id <> v_request.branch_id then
      raise exception 'The employee has moved to another branch; ask the Branch Admin to file it again' using errcode = '22023';
    end if;
    insert into public.branch_employee_cash_advance_loan (
      branch_id, employee_code, advance_date, advance_amount, created_by_branch_admin_id
    ) values (
      v_request.branch_id, v_employee.employee_code, private.manila_today(), v_request.amount,
      v_request.prepared_by_branch_admin_id
    ) returning id into v_loan_id;
    update public.employee_app_cash_advance_request set
      status = 'approved', approved_at = now(), approved_by = v_user.auth_user_id,
      approved_by_name = v_user.full_name, release_date = private.manila_today(),
      approved_cash_advance_loan_id = v_loan_id, updated_at = now()
    where id = v_request.id;
    perform private.audit('cash_advance_approved', v_request.id, v_request.ca_no, jsonb_build_object('loan_id', v_loan_id));
    return 'approved';

  elsif p_action = 'reject' then
    if not ((v_user.role = 'branch_admin' and v_request.status = 'pending')
         or (v_user.role = 'store_manager' and v_request.status = 'prepared')) then
      raise exception 'You cannot deny this request at its current step' using errcode = '42501';
    end if;
    if v_note is null then raise exception 'Write the reason for denying the request' using errcode = '22023'; end if;
    update public.employee_app_cash_advance_request set
      status = 'rejected', rejected_at = now(), rejected_by = v_user.auth_user_id,
      rejected_by_name = v_user.full_name, rejection_reason = left(v_note, 500),
      rejected_stage = v_request.status, updated_at = now()
    where id = v_request.id;
    perform private.audit('cash_advance_denied', v_request.id, v_request.ca_no);
    return 'rejected';

  elsif p_action = 'cancel' then
    if v_user.role <> 'employee' then raise exception 'Only the employee can cancel the request' using errcode = '42501'; end if;
    if v_request.status not in ('pending', 'prepared') then raise exception 'This request can no longer be cancelled' using errcode = '22023'; end if;
    update public.employee_app_cash_advance_request set status = 'cancelled', updated_at = now() where id = v_request.id;
    return 'cancelled';
  end if;

  raise exception 'Unknown action' using errcode = '22023';
end;
$$;

-- Everything the printed Cash Advance Form needs, including the deduction ledger.
create function public.wf_get_cash_advance_form(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_request public.employee_app_cash_advance_request;
  v_result jsonb;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into v_request from public.employee_app_cash_advance_request where id = p_request_id;
  if not found then raise exception 'Cash advance request not found' using errcode = 'P0002'; end if;
  if (v_user.role = 'employee' and v_user.employee_id <> v_request.employee_id)
     or (v_user.role in ('branch_admin', 'store_manager') and v_user.branch_id <> v_request.branch_id)
     or v_user.role not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner') then
    raise exception 'You cannot open this form' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', r.id, 'ca_no', r.ca_no, 'payee', r.payee, 'department', r.department, 'purpose', r.purpose,
    'amount', r.amount, 'advance_date', r.advance_date, 'release_date', r.release_date, 'status', r.status,
    'submitted_at', r.submitted_at,
    'prepared_at', r.prepared_at, 'prepared_by_name', r.prepared_by_name,
    'approved_at', r.approved_at, 'approved_by_name', r.approved_by_name,
    'rejected_at', r.rejected_at, 'rejected_by_name', r.rejected_by_name,
    'rejection_reason', r.rejection_reason, 'remarks', r.remarks,
    'employee_code', e.employee_code, 'employee_name', e.name, 'employee_position', e.position,
    'branch_name', b.name,
    'loan_amount', loan.advance_amount,
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period_start', p.period_start, 'period_end', p.period_end, 'amount', p.amount
      ) order by p.period_start, p.created_at)
      from public.branch_employee_cash_advance_payment p where p.advance_id = loan.id
    ), '[]'::jsonb)
  ) into v_result
  from public.employee_app_cash_advance_request r
  join public.employee e on e.id = r.employee_id
  join public.branch b on b.id = r.branch_id
  left join public.branch_employee_cash_advance_loan loan on loan.id = r.approved_cash_advance_loan_id
  where r.id = v_request.id;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Leave requests
-- ---------------------------------------------------------------------------------------------

alter table public.branch_employee_leave_request
  add column approval_stage text not null default 'legacy',
  add column requested_by_employee_id uuid references public.employee (id) on delete restrict,
  add column prepared_at timestamptz,
  add column prepared_by uuid references auth.users (id) on delete set null,
  add column prepared_by_name text,
  add column prepared_by_branch_admin_id uuid references public.branch_admin (id) on delete set null,
  add column certified_at timestamptz,
  add column certified_by uuid references auth.users (id) on delete set null,
  add column certified_by_name text,
  add column manager_approved_at timestamptz,
  add column manager_approved_by uuid references auth.users (id) on delete set null,
  add column manager_approved_by_name text,
  add column decided_at timestamptz,
  add column decided_by uuid references auth.users (id) on delete set null,
  add column decided_by_name text,
  add column rejection_reason text,
  add column rejected_stage text;

-- Rows filed before this migration keep 'legacy'; new rows start at 'filed'.
alter table public.branch_employee_leave_request alter column approval_stage set default 'filed';
alter table public.branch_employee_leave_request add constraint branch_employee_leave_request_approval_stage_check
  check (approval_stage in ('legacy', 'filed', 'prepared', 'certified', 'manager_approved', 'decided'));

alter table public.branch_employee_leave_request drop constraint branch_employee_leave_request_status_check;
alter table public.branch_employee_leave_request add constraint branch_employee_leave_request_status_check
  check (status in ('pending', 'approved', 'rejected', 'cancelled'));

alter table public.branch_employee_leave_request drop constraint branch_employee_leave_request_requester_check;
alter table public.branch_employee_leave_request add constraint branch_employee_leave_request_requester_check check (
  (requested_by_branch_admin_id is not null)::int
  + (requested_by_tafi_admin_id is not null)::int
  + (requested_by_employee_id is not null)::int = 1
);
create index branch_employee_leave_request_stage_idx
  on public.branch_employee_leave_request (branch_id, status, approval_stage);

-- Staff filings (Branch Admin / TAFI Admin pages) now enter the approval flow instead of being
-- approved on the spot: status 'pending', stage 'prepared' (Branch Admin) or 'certified'
-- (TAFI Admin), and no attendance until the Owner accepts.
create function private.wf_stamp_staff_leave_filing(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.branch_employee_leave_request;
  v_name text;
begin
  select * into v_request from public.branch_employee_leave_request where id = p_request_id;
  if v_request.requested_by_branch_admin_id is not null then
    select name into v_name from public.branch_admin where id = v_request.requested_by_branch_admin_id;
    update public.branch_employee_leave_request set
      approval_stage = 'prepared', prepared_at = now(), prepared_by = auth.uid(), prepared_by_name = v_name,
      prepared_by_branch_admin_id = v_request.requested_by_branch_admin_id
    where id = p_request_id;
  else
    select name into v_name from public.tafi_admin where id = v_request.requested_by_tafi_admin_id;
    update public.branch_employee_leave_request set
      approval_stage = 'certified',
      prepared_at = now(), prepared_by = auth.uid(), prepared_by_name = v_name,
      certified_at = now(), certified_by = auth.uid(), certified_by_name = v_name
    where id = p_request_id;
  end if;
end;
$$;
revoke all on function private.wf_stamp_staff_leave_filing(uuid) from public, anon, authenticated;

do $migration$
declare
  v_definition text;
  v_updated text;
  nl text := chr(10);
  procedure_name constant text := 'public.file_employee_leave_request_internal(uuid, uuid, uuid, text, date, date, text, text, jsonb)';
begin
  v_definition := pg_get_functiondef(procedure_name::regprocedure);
  -- function bodies created from CRLF files keep CRLF line endings
  if position(chr(13) || chr(10) in v_definition) > 0 then nl := chr(13) || chr(10); end if;
  v_updated := v_definition;

  -- insert as pending instead of approved
  v_updated := replace(v_updated,
    '''approved'',' || nl || '    p_requested_by_branch_admin_id,',
    '''pending'',' || nl || '    p_requested_by_branch_admin_id,');
  -- stamp the approval stage right after the insert
  v_updated := replace(v_updated,
    '  returning id into v_request_id;',
    '  returning id into v_request_id;' || nl || '  perform private.wf_stamp_staff_leave_filing(v_request_id);');
  -- attendance is written when the Owner accepts (public.wf_leave_action), not at filing
  v_updated := replace(v_updated,
    '  for v_day_offset in 0..(v_day_count - 1)',
    '  if false then -- leave attendance is recorded when the Owner accepts the request' || nl
      || '  for v_day_offset in 0..(v_day_count - 1)');
  v_updated := replace(v_updated,
    '  end loop;' || nl || nl || '  return v_request_id;',
    '  end loop;' || nl || '  end if;' || nl || nl || '  return v_request_id;');

  if (length(v_updated) - length(v_definition)) <> (
       length('pending') - length('approved')
       + length(nl || '  perform private.wf_stamp_staff_leave_filing(v_request_id);')
       + length('  if false then -- leave attendance is recorded when the Owner accepts the request' || nl)
       + length('  end if;' || nl)
     ) then
    raise exception 'file_employee_leave_request_internal did not match the expected text; update this migration';
  end if;
  execute v_updated;
end;
$migration$;

-- The old one-step approve/reject only applies to requests filed before the approval flow.
do $migration$
declare
  v_name text;
  v_definition text;
  v_updated text;
  nl text := chr(10);
begin
  foreach v_name in array array[
    'public.branch_admin_update_employee_leave_request_status(uuid, uuid, text)',
    'public.tafi_admin_update_employee_leave_request_status(uuid, uuid, uuid, text)'
  ] loop
    v_definition := pg_get_functiondef(v_name::regprocedure);
    nl := case when position(chr(13) || chr(10) in v_definition) > 0 then chr(13) || chr(10) else chr(10) end;
    v_updated := replace(v_definition,
      '    and leave_request.status = ''pending''' || nl || '  for update;',
      '    and leave_request.status = ''pending''' || nl || '    and leave_request.approval_stage = ''legacy''' || nl || '  for update;');
    if v_updated = v_definition then
      raise exception '% did not match the expected text; update this migration', v_name;
    end if;
    execute v_updated;
  end loop;
end;
$migration$;

-- Branch Admin and TAFI Admin leave lists: add the approval stage.
drop function public.branch_admin_list_employee_leave_requests(uuid);
create function public.branch_admin_list_employee_leave_requests(p_session_token uuid)
returns table (
  id uuid, employee_code text, employee_name text, employee_position text, start_date date, end_date date,
  leave_type text, credit_days numeric, reason text, status text, created_at timestamptz, attachments jsonb,
  approval_stage text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select branch_admin.branch_id into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as branch_admin on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  return query
  select r.id, r.employee_code, e.name, e.position, r.start_date, r.end_date, r.leave_type, r.credit_days,
    r.reason, r.status, r.created_at,
    coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'file_name', a.file_name) order by a.created_at, a.id)
      from public.branch_employee_leave_request_attachment a where a.leave_request_id = r.id
    ), '[]'::jsonb),
    r.approval_stage
  from public.branch_employee_leave_request r
  join public.employee e on e.branch_id = r.branch_id and e.employee_code = r.employee_code
  where r.branch_id = v_branch_id
  order by r.created_at desc, r.id;
end;
$$;

drop function public.tafi_admin_list_employee_leave_requests(uuid, uuid);
create function public.tafi_admin_list_employee_leave_requests(p_session_token uuid, p_branch_id uuid)
returns table (
  id uuid, employee_code text, employee_name text, employee_position text, start_date date, end_date date,
  leave_type text, credit_days numeric, reason text, status text, created_at timestamptz, attachments jsonb,
  approval_stage text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token and admin_session.expires_at > now()
  ) then
    raise exception 'Invalid or expired TAFI Admin session' using errcode = '28000';
  end if;
  if p_branch_id is null or not exists (select 1 from public.branch where id = p_branch_id) then
    raise exception 'Selected branch was not found';
  end if;

  return query
  select r.id, r.employee_code, e.name, e.position, r.start_date, r.end_date, r.leave_type, r.credit_days,
    r.reason, r.status, r.created_at,
    coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'file_name', a.file_name) order by a.created_at, a.id)
      from public.branch_employee_leave_request_attachment a where a.leave_request_id = r.id
    ), '[]'::jsonb),
    r.approval_stage
  from public.branch_employee_leave_request r
  join public.employee e on e.branch_id = r.branch_id and e.employee_code = r.employee_code
  where r.branch_id = p_branch_id
  order by r.created_at desc, r.id;
end;
$$;

-- Employee files a leave request from the phone app (stage 'filed').
create function public.emp_file_leave_request(p_leave_type text, p_start_date date, p_end_date date, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.current_employee();
  v_days integer;
  v_credit_days numeric := 0;
  v_available numeric;
  v_id uuid;
begin
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Choose a valid start and end date' using errcode = '22023';
  end if;
  if p_end_date - p_start_date > 120 then
    raise exception 'A leave request can cover at most 121 days' using errcode = '22023';
  end if;
  if p_leave_type is null or p_leave_type not in (
    'vl_with_pay', 'vl_without_pay', 'maternity_leave', 'paternity_leave',
    'birthday_leave', 'authorized_leave', 'sick_leave', 'emergency_leave'
  ) then
    raise exception 'Choose a leave type' using errcode = '22023';
  end if;
  if nullif(trim(p_reason), '') is null or length(trim(p_reason)) > 500 then
    raise exception 'Write a reason of up to 500 characters' using errcode = '22023';
  end if;

  v_days := p_end_date - p_start_date + 1;
  if p_leave_type = 'vl_with_pay' then
    if v_employee.employment_classification is distinct from 'Regular' then
      raise exception 'Only Regular employees can use leave credits (Vacation Leave with Pay)' using errcode = '22023';
    end if;
    v_credit_days := v_days;
    select s.available_balance into v_available from private.leave_credit_summary(v_employee.id) s;
    if v_credit_days > coalesce(v_available, 0) then
      raise exception 'Not enough leave credits: % day(s) available', coalesce(v_available, 0) using errcode = '22023';
    end if;
  end if;

  if exists (
    select 1 from public.branch_employee_leave_request r
    where r.branch_id = v_employee.branch_id and r.employee_code = v_employee.employee_code
      and r.status in ('approved', 'pending')
      and r.start_date <= p_end_date and r.end_date >= p_start_date
  ) then
    raise exception 'These dates overlap another leave request' using errcode = '23505';
  end if;

  insert into public.branch_employee_leave_request (
    branch_id, employee_code, start_date, end_date, leave_type, credit_days, reason, status,
    approval_stage, requested_by_employee_id
  ) values (
    v_employee.branch_id, v_employee.employee_code, p_start_date, p_end_date, p_leave_type,
    v_credit_days, trim(p_reason), 'pending', 'filed', v_employee.id
  ) returning id into v_id;
  return v_id;
end;
$$;

-- Writes the leave days into attendance when the Owner accepts.
create function private.wf_apply_leave(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.branch_employee_leave_request;
  v_employee public.employee;
  v_offset integer;
  v_saved bigint;
begin
  select * into v_request from public.branch_employee_leave_request where id = p_request_id;
  select * into v_employee from public.employee
  where branch_id = v_request.branch_id and employee_code = v_request.employee_code
  for update;
  if not found then raise exception 'The employee of this request was not found' using errcode = 'P0002'; end if;

  if exists (
    select 1 from public.branch_employee_leave_request other
    where other.branch_id = v_request.branch_id and other.employee_code = v_request.employee_code
      and other.id <> v_request.id and other.status = 'approved'
      and other.start_date <= v_request.end_date and other.end_date >= v_request.start_date
  ) then
    raise exception 'These leave dates overlap another approved leave request' using errcode = '23505';
  end if;
  if exists (
    select 1 from public.employee_attendance a
    where a.employee_id = v_employee.id
      and a.attendance_date between v_request.start_date and v_request.end_date
      and a.status not in ('absent', 'not_marked', v_request.leave_type)
  ) then
    raise exception 'One or more leave dates already have a different attendance record' using errcode = '23505';
  end if;

  for v_offset in 0..(v_request.end_date - v_request.start_date) loop
    insert into public.employee_attendance as current_attendance (
      employee_id, attendance_date, status, late_minutes, daily_rate_snapshot,
      submitted_by, submitted_by_tafi_admin_id, updated_at
    ) values (
      v_employee.id, v_request.start_date + v_offset, v_request.leave_type, 0, v_employee.daily_rate,
      coalesce(v_request.prepared_by_branch_admin_id, v_request.requested_by_branch_admin_id),
      v_request.requested_by_tafi_admin_id, now()
    )
    on conflict (employee_id, attendance_date) do update
    set status = excluded.status, late_minutes = 0, daily_rate_snapshot = excluded.daily_rate_snapshot,
      submitted_by = excluded.submitted_by, submitted_by_tafi_admin_id = excluded.submitted_by_tafi_admin_id,
      updated_at = now()
    where current_attendance.status in ('absent', 'not_marked', v_request.leave_type);
    get diagnostics v_saved = row_count;
    if v_saved <> 1 then
      raise exception 'Could not record leave attendance for %', v_request.start_date + v_offset;
    end if;
  end loop;
end;
$$;
revoke all on function private.wf_apply_leave(uuid) from public, anon, authenticated;

create function public.wf_list_leave_requests(p_branch_id uuid default null, p_status text default null)
returns table (
  id uuid, branch_id uuid, branch_name text, employee_id uuid, employee_code text, employee_name text,
  employee_position text, leave_type text, start_date date, end_date date, credit_days numeric, reason text,
  status text, approval_stage text, filed_by_name text, filed_by_role text, created_at timestamptz,
  prepared_at timestamptz, prepared_by_name text, certified_at timestamptz, certified_by_name text,
  manager_approved_at timestamptz, manager_approved_by_name text, decided_at timestamptz, decided_by_name text,
  rejection_reason text, rejected_stage text, attachment_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_branch uuid;
  v_employee public.employee;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;
  if v_user.role = 'employee' then
    select * into v_employee from public.employee where id = v_user.employee_id;
  else
    v_branch := private.wf_scope_branch(v_user, p_branch_id);
  end if;

  return query
  select r.id, r.branch_id, b.name, e.id, e.employee_code, e.name, e.position, r.leave_type,
    r.start_date, r.end_date, r.credit_days, r.reason, r.status, r.approval_stage,
    coalesce(ba.name, ta.name, fe.name),
    case when r.requested_by_employee_id is not null then 'Employee'
         when r.requested_by_tafi_admin_id is not null then 'TAFI Admin'
         else 'Branch Admin' end,
    r.created_at, r.prepared_at, r.prepared_by_name, r.certified_at, r.certified_by_name,
    r.manager_approved_at, r.manager_approved_by_name, r.decided_at, r.decided_by_name,
    r.rejection_reason, r.rejected_stage,
    (select count(*)::integer from public.branch_employee_leave_request_attachment a where a.leave_request_id = r.id)
  from public.branch_employee_leave_request r
  join public.employee e on e.branch_id = r.branch_id and e.employee_code = r.employee_code
  join public.branch b on b.id = r.branch_id
  left join public.branch_admin ba on ba.id = r.requested_by_branch_admin_id
  left join public.tafi_admin ta on ta.id = r.requested_by_tafi_admin_id
  left join public.employee fe on fe.id = r.requested_by_employee_id
  where (v_employee.id is null or (r.branch_id = v_employee.branch_id and r.employee_code = v_employee.employee_code))
    and (v_branch is null or r.branch_id = v_branch)
    and (p_status is null or r.status = p_status)
  order by r.created_at desc, r.id;
end;
$$;

create function public.wf_leave_action(p_request_id uuid, p_action text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_request public.branch_employee_leave_request;
  v_note text := nullif(trim(p_note), '');
  v_expected_role public.app_role;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;

  select * into v_request from public.branch_employee_leave_request where id = p_request_id for update;
  if not found then raise exception 'Leave request not found' using errcode = 'P0002'; end if;
  if v_user.role in ('branch_admin', 'store_manager') and v_user.branch_id <> v_request.branch_id then
    raise exception 'This request belongs to another branch' using errcode = '42501';
  end if;
  if v_request.status <> 'pending' or v_request.approval_stage in ('legacy', 'decided') then
    raise exception 'This leave request is already closed' using errcode = '22023';
  end if;

  -- Who acts at each step.
  v_expected_role := case v_request.approval_stage
    when 'filed' then 'branch_admin'
    when 'prepared' then 'tafi_admin'
    when 'certified' then 'store_manager'
    when 'manager_approved' then 'owner'
  end;

  if p_action = 'cancel' then
    if not (v_user.role = 'employee' and v_user.employee_id = v_request.requested_by_employee_id) then
      raise exception 'Only the employee who filed the request can cancel it' using errcode = '42501';
    end if;
    update public.branch_employee_leave_request set status = 'cancelled', updated_at = now() where id = v_request.id;
    return 'cancelled';
  end if;

  if v_user.role <> v_expected_role then
    raise exception 'This request is waiting for the %', replace(initcap(replace(v_expected_role::text, '_', ' ')), 'Tafi', 'TAFI')
      using errcode = '42501';
  end if;

  if p_action = 'reject' then
    if v_note is null then raise exception 'Write the reason for denying the request' using errcode = '22023'; end if;
    update public.branch_employee_leave_request set
      status = 'rejected', rejection_reason = left(v_note, 500), rejected_stage = v_request.approval_stage,
      decided_at = case when v_user.role = 'owner' then now() else decided_at end,
      decided_by = case when v_user.role = 'owner' then v_user.auth_user_id else decided_by end,
      decided_by_name = case when v_user.role = 'owner' then v_user.full_name else decided_by_name end,
      updated_at = now()
    where id = v_request.id;
    perform private.audit('leave_denied', v_request.id, v_request.employee_code,
      jsonb_build_object('stage', v_request.approval_stage));
    return 'rejected';
  end if;

  if v_request.approval_stage = 'filed' and p_action = 'prepare' then
    update public.branch_employee_leave_request set
      approval_stage = 'prepared', prepared_at = now(), prepared_by = v_user.auth_user_id,
      prepared_by_name = v_user.full_name, prepared_by_branch_admin_id = v_user.profile_id, updated_at = now()
    where id = v_request.id;
    return 'prepared';
  elsif v_request.approval_stage = 'prepared' and p_action = 'certify' then
    update public.branch_employee_leave_request set
      approval_stage = 'certified', certified_at = now(), certified_by = v_user.auth_user_id,
      certified_by_name = v_user.full_name, updated_at = now()
    where id = v_request.id;
    return 'certified';
  elsif v_request.approval_stage = 'certified' and p_action = 'approve' then
    update public.branch_employee_leave_request set
      approval_stage = 'manager_approved', manager_approved_at = now(), manager_approved_by = v_user.auth_user_id,
      manager_approved_by_name = v_user.full_name, updated_at = now()
    where id = v_request.id;
    return 'manager_approved';
  elsif v_request.approval_stage = 'manager_approved' and p_action = 'accept' then
    perform private.wf_apply_leave(v_request.id);
    update public.branch_employee_leave_request set
      status = 'approved', approval_stage = 'decided', decided_at = now(), decided_by = v_user.auth_user_id,
      decided_by_name = v_user.full_name, updated_at = now()
    where id = v_request.id;
    perform private.audit('leave_accepted', v_request.id, v_request.employee_code);
    return 'approved';
  end if;

  raise exception 'That action does not fit this step of the request' using errcode = '22023';
end;
$$;

create function public.wf_get_leave_form(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_request public.branch_employee_leave_request;
  v_employee public.employee;
  v_result jsonb;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into v_request from public.branch_employee_leave_request where id = p_request_id;
  if not found then raise exception 'Leave request not found' using errcode = 'P0002'; end if;
  select * into v_employee from public.employee
  where branch_id = v_request.branch_id and employee_code = v_request.employee_code;
  if (v_user.role = 'employee' and v_user.employee_id <> v_employee.id)
     or (v_user.role in ('branch_admin', 'store_manager') and v_user.branch_id <> v_request.branch_id)
     or v_user.role not in ('employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner') then
    raise exception 'You cannot open this form' using errcode = '42501';
  end if;

  select to_jsonb(l) into v_result
  from public.wf_list_leave_requests(v_request.branch_id, null) l
  where l.id = v_request.id;
  -- wf_list_leave_requests scopes by the caller; employees get their own rows through it too.
  if v_result is null then
    raise exception 'You cannot open this form' using errcode = '42501';
  end if;
  return v_result || jsonb_build_object(
    'employment_classification', v_employee.employment_classification,
    'leave_balance', (select to_jsonb(s) from private.leave_credit_summary(v_employee.id) s)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Overview numbers (Store Manager, Branch Admin, TAFI Admin, Owner)
-- ---------------------------------------------------------------------------------------------

create function public.wf_branch_overview(p_branch_id uuid default null)
returns table (
  branch_id uuid, branch_name text, active_employees integer, present_today integer, late_today integer,
  absent_today integer, leave_today integer, not_marked_today integer,
  ca_waiting_branch_admin integer, ca_waiting_store_manager integer, ca_outstanding_balance numeric,
  leave_waiting_branch_admin integer, leave_waiting_tafi_admin integer,
  leave_waiting_store_manager integer, leave_waiting_owner integer,
  has_store_manager boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_branch uuid;
  v_today date := private.manila_today();
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;
  v_branch := private.wf_scope_branch(v_user, p_branch_id);

  return query
  select b.id, b.name,
    (select count(*)::integer from public.employee e where e.branch_id = b.id and e.employment_status = 'active'),
    (select count(*)::integer from public.employee e join public.employee_attendance a on a.employee_id = e.id
      where e.branch_id = b.id and e.employment_status = 'active' and a.attendance_date = v_today
        and a.status in ('present', 'half_day')),
    (select count(*)::integer from public.employee e join public.employee_attendance a on a.employee_id = e.id
      where e.branch_id = b.id and e.employment_status = 'active' and a.attendance_date = v_today
        and a.status = 'present_late'),
    (select count(*)::integer from public.employee e join public.employee_attendance a on a.employee_id = e.id
      where e.branch_id = b.id and e.employment_status = 'active' and a.attendance_date = v_today
        and a.status = 'absent'),
    (select count(*)::integer from public.employee e join public.employee_attendance a on a.employee_id = e.id
      where e.branch_id = b.id and e.employment_status = 'active' and a.attendance_date = v_today
        and a.status not in ('present', 'half_day', 'present_late', 'absent', 'not_marked')),
    (select count(*)::integer from public.employee e
      left join public.employee_attendance a on a.employee_id = e.id and a.attendance_date = v_today
      where e.branch_id = b.id and e.employment_status = 'active' and coalesce(a.status, 'not_marked') = 'not_marked'),
    (select count(*)::integer from public.employee_app_cash_advance_request r where r.branch_id = b.id and r.status = 'pending'),
    (select count(*)::integer from public.employee_app_cash_advance_request r where r.branch_id = b.id and r.status = 'prepared'),
    (select coalesce(sum(greatest(loan.advance_amount - coalesce((
        select sum(p.amount) from public.branch_employee_cash_advance_payment p where p.advance_id = loan.id), 0), 0)), 0)
      from public.branch_employee_cash_advance_loan loan where loan.branch_id = b.id),
    (select count(*)::integer from public.branch_employee_leave_request r where r.branch_id = b.id and r.status = 'pending' and r.approval_stage = 'filed'),
    (select count(*)::integer from public.branch_employee_leave_request r where r.branch_id = b.id and r.status = 'pending' and r.approval_stage = 'prepared'),
    (select count(*)::integer from public.branch_employee_leave_request r where r.branch_id = b.id and r.status = 'pending' and r.approval_stage = 'certified'),
    (select count(*)::integer from public.branch_employee_leave_request r where r.branch_id = b.id and r.status = 'pending' and r.approval_stage = 'manager_approved'),
    exists (select 1 from public.app_user u where u.branch_id = b.id and u.role = 'store_manager' and u.is_active)
  from public.branch b
  where v_branch is null or b.id = v_branch
  order by b.name;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Employee app
-- ---------------------------------------------------------------------------------------------

create function public.emp_get_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.current_employee();
  v_branch public.branch;
begin
  select * into v_branch from public.branch where id = v_employee.branch_id;
  return to_jsonb(v_employee) - 'created_at' - 'updated_at'
    || jsonb_build_object(
      'branch_name', v_branch.name, 'branch_location', v_branch.location,
      'payroll_frequency', v_branch.payroll_frequency,
      'account_email', (select email from public.app_user where auth_user_id = auth.uid())
    );
end;
$$;

create function public.emp_get_photo()
returns table (content_type text, photo_base64 text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.current_employee();
begin
  return query
  select p.content_type, encode(p.image_data, 'base64')
  from public.employee_profile_photo p where p.employee_id = v_employee.id;
end;
$$;

create function public.emp_list_attendance(p_start_date date, p_end_date date)
returns table (attendance_date date, shift text, status text, late_minutes integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.current_employee();
begin
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date or p_end_date - p_start_date > 400 then
    raise exception 'Choose a valid date range' using errcode = '22023';
  end if;
  return query
  select a.attendance_date, a.shift, a.status, a.late_minutes
  from public.employee_attendance a
  where a.employee_id = v_employee.id and a.attendance_date between p_start_date and p_end_date
  order by a.attendance_date;
end;
$$;

create function public.emp_get_leave_summary()
returns table (
  employment_classification text, earned_credits numeric, manual_credits numeric,
  used_credits numeric, pending_credits numeric, balance numeric, available_balance numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.current_employee();
begin
  return query select * from private.leave_credit_summary(v_employee.id);
end;
$$;

-- Cash advance loans of the signed-in employee with what is paid and what remains.
create function public.emp_list_cash_advances()
returns table (
  loan_id uuid, advance_date date, advance_amount numeric, paid numeric, balance numeric, payments jsonb, ca_no text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.current_employee();
begin
  return query
  select loan.id, loan.advance_date, loan.advance_amount,
    coalesce(paid.amount, 0),
    greatest(loan.advance_amount - coalesce(paid.amount, 0), 0),
    coalesce((
      select jsonb_agg(jsonb_build_object('period_start', p.period_start, 'period_end', p.period_end, 'amount', p.amount)
        order by p.period_start)
      from public.branch_employee_cash_advance_payment p where p.advance_id = loan.id
    ), '[]'::jsonb),
    (select r.ca_no from public.employee_app_cash_advance_request r where r.approved_cash_advance_loan_id = loan.id limit 1)
  from public.branch_employee_cash_advance_loan loan
  left join lateral (
    select sum(p.amount) as amount from public.branch_employee_cash_advance_payment p where p.advance_id = loan.id
  ) paid on true
  where loan.branch_id = v_employee.branch_id and loan.employee_code = v_employee.employee_code
  order by loan.advance_date desc, loan.created_at desc;
end;
$$;

-- The data the payslip calculation needs, for the signed-in employee only.
-- p_periods: [{"startDate": "2026-12-01", "endDate": "2026-12-07"}, ...] inside the range.
create function public.emp_get_payslip_data(p_start_date date, p_end_date date, p_periods jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.current_employee();
  v_enabled jsonb := '[]'::jsonb;
  v_period jsonb;
  v_period_start date;
  v_period_end date;
begin
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date or p_end_date - p_start_date > 31 then
    raise exception 'Choose a valid payslip month' using errcode = '22023';
  end if;
  if jsonb_typeof(p_periods) is distinct from 'array' or jsonb_array_length(p_periods) = 0
     or jsonb_array_length(p_periods) > 6 then
    raise exception 'Choose a valid payroll period' using errcode = '22023';
  end if;
  for v_period in select value from jsonb_array_elements(p_periods) loop
    v_period_start := (v_period->>'startDate')::date;
    v_period_end := (v_period->>'endDate')::date;
    if v_period_start is null or v_period_end is null or v_period_end < v_period_start
       or v_period_end > v_period_start + 15 then
      raise exception 'Choose a valid payroll period' using errcode = '22023';
    end if;
    v_enabled := v_enabled || to_jsonb(public.contribution_period_enabled_for_branch(
      v_employee.branch_id, v_period_start, v_period_end));
  end loop;

  return jsonb_build_object(
    'employee', jsonb_build_object(
      'id', v_employee.employee_code, 'name', v_employee.name, 'position', v_employee.position,
      'dailyRate', v_employee.daily_rate, 'employmentClassification', v_employee.employment_classification
    ),
    'attendanceRecords', coalesce((
      select jsonb_agg(jsonb_build_object('employee_code', v_employee.employee_code,
        'attendance_date', a.attendance_date, 'shift', a.shift, 'status', a.status, 'late_minutes', a.late_minutes)
        order by a.attendance_date)
      from public.employee_attendance a
      where a.employee_id = v_employee.id and a.attendance_date between p_start_date and p_end_date
    ), '[]'::jsonb),
    'cashAdvancePayments', coalesce((
      select jsonb_agg(jsonb_build_object('employee_code', p.employee_code, 'amount', p.amount,
        'period_start', p.period_start, 'period_end', p.period_end))
      from public.branch_employee_cash_advance_payment p
      where p.branch_id = v_employee.branch_id and p.employee_code = v_employee.employee_code
        and p.period_start >= p_start_date and p.period_end <= p_end_date
    ), '[]'::jsonb),
    'contributions', coalesce((
      select jsonb_agg(jsonb_build_object('employee_code', c.employee_code,
        'sss', c.sss, 'philhealth', c.philhealth, 'pagibig', c.pagibig))
      from public.branch_employee_contribution c
      where c.branch_id = v_employee.branch_id and c.employee_code = v_employee.employee_code
    ), '[]'::jsonb),
    'hdmfPayments', coalesce((
      select jsonb_agg(jsonb_build_object('employee_code', p.employee_code, 'amount', p.amount))
      from public.branch_employee_hdmf_payment p
      where p.branch_id = v_employee.branch_id and p.employee_code = v_employee.employee_code
        and p.period_start >= p_start_date and p.period_end <= p_end_date
    ), '[]'::jsonb),
    'otherDeductions', coalesce((
      select jsonb_agg(jsonb_build_object('employee_code', d.employee_code, 'amount', d.amount, 'description', d.description))
      from public.branch_employee_other_deduction d
      where d.branch_id = v_employee.branch_id and d.employee_code = v_employee.employee_code
        and d.period_start between p_start_date and p_end_date
    ), '[]'::jsonb),
    'payrollAdditions', coalesce((
      select jsonb_agg(jsonb_build_object('employee_code', d.employee_code, 'amount', d.amount, 'addition_type', d.addition_type))
      from public.branch_employee_payroll_addition d
      where d.branch_id = v_employee.branch_id and d.employee_code = v_employee.employee_code
        and d.period_start >= p_start_date and d.period_end <= p_end_date
    ), '[]'::jsonb),
    'undertimeDeductions', coalesce((
      select jsonb_agg(jsonb_build_object('employee_code', d.employee_code, 'amount', d.amount))
      from public.branch_employee_undertime_deduction d
      where d.branch_id = v_employee.branch_id and d.employee_code = v_employee.employee_code
        and d.period_start >= p_start_date and d.period_end <= p_end_date
    ), '[]'::jsonb),
    'contributionPeriodsEnabled', v_enabled
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Access: new public functions are for signed-in users only
-- ---------------------------------------------------------------------------------------------

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'sa_create_account', 'sa_update_account', 'sa_list_employees', 'app_start_session',
        'emp_submit_cash_advance', 'emp_file_leave_request', 'emp_get_profile', 'emp_get_photo',
        'emp_list_attendance', 'emp_get_leave_summary', 'emp_list_cash_advances', 'emp_get_payslip_data',
        'wf_list_cash_advance_requests', 'wf_cash_advance_action', 'wf_get_cash_advance_form',
        'wf_list_leave_requests', 'wf_leave_action', 'wf_get_leave_form', 'wf_branch_overview',
        'branch_admin_list_employee_leave_requests', 'tafi_admin_list_employee_leave_requests'
      )
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end;
$$;

revoke all on private.cash_advance_number_counter from public, anon, authenticated;
