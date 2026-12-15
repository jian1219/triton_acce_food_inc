-- Payroll frequency per branch (weekly or semi-monthly) and TAFI Admin correction tools.
--
-- 1. branch.payroll_frequency: 'weekly' (default) or 'semi_monthly' (1st–15th, 16th–end of month).
--    TAFI - HO keeps the semi-monthly payroll it already used.
-- 2. Payroll entry tables and functions accepted periods of at most 7 days. They now accept
--    periods of up to 16 days so a semi-monthly period can be saved as one entry.
--    Mandatory contributions apply to a period when any enabled schedule start falls inside it.
-- 3. TAFI Admin can now correct wrong entries: edit/delete other deductions, edit/delete
--    cash advances, delete HDMF repayments/loans, undertime records and overtime hours.

-- 1. Payroll frequency ------------------------------------------------------------------
alter table public.branch
  add column if not exists payroll_frequency text not null default 'weekly';

alter table public.branch drop constraint if exists branch_payroll_frequency_check;
alter table public.branch
  add constraint branch_payroll_frequency_check
  check (payroll_frequency in ('weekly', 'semi_monthly'));

update public.branch set payroll_frequency = 'semi_monthly' where name = 'TAFI - HO';

-- 2. Allow periods of up to 16 days ---------------------------------------------------------
alter table public.branch_employee_cash_advance drop constraint branch_employee_cash_advance_period;
alter table public.branch_employee_cash_advance add constraint branch_employee_cash_advance_period
  check (period_end >= period_start and period_end <= period_start + 15);

alter table public.branch_employee_cash_advance_payment drop constraint branch_employee_cash_advance_payment_period;
alter table public.branch_employee_cash_advance_payment add constraint branch_employee_cash_advance_payment_period
  check (period_end >= period_start and period_end <= period_start + 15);

alter table public.branch_employee_hdmf_payment drop constraint branch_employee_hdmf_payment_period;
alter table public.branch_employee_hdmf_payment add constraint branch_employee_hdmf_payment_period
  check (period_end >= period_start and period_end <= period_start + 15);

alter table public.branch_employee_undertime_deduction drop constraint branch_employee_undertime_deduction_period;
alter table public.branch_employee_undertime_deduction add constraint branch_employee_undertime_deduction_period
  check (period_end >= period_start and period_end <= period_start + 15);

alter table public.branch_employee_payroll_addition drop constraint branch_employee_payroll_addition_period;
alter table public.branch_employee_payroll_addition add constraint branch_employee_payroll_addition_period
  check (period_end >= period_start and period_end <= period_start + 15);

alter table public.branch_weekly_payroll_snapshot drop constraint branch_weekly_payroll_snapshot_dates;
alter table public.branch_weekly_payroll_snapshot add constraint branch_weekly_payroll_snapshot_dates
  check (period_end >= period_start and period_end <= period_start + 15);

alter table public.branch_employee_other_deduction drop constraint branch_employee_other_deduction_period;
alter table public.branch_employee_other_deduction add constraint branch_employee_other_deduction_period
  check (period_end >= period_start and period_end <= period_start + 15);

alter table public.branch_employee_holiday_pay drop constraint branch_employee_holiday_pay_week;
alter table public.branch_employee_holiday_pay add constraint branch_employee_holiday_pay_week
  check (period_end >= period_start and period_end <= period_start + 15
    and holiday_date >= period_start and holiday_date <= period_end);

alter table public.branch_employee_holiday_pay_rule drop constraint branch_employee_holiday_pay_rule_week;
alter table public.branch_employee_holiday_pay_rule add constraint branch_employee_holiday_pay_rule_week
  check (period_end >= period_start and period_end <= period_start + 15
    and holiday_date >= period_start and holiday_date <= period_end);

-- Rewrite each payroll function's 7-day period check to 16 days. The live definitions are
-- edited in place so nothing else in them changes.
do $migration$
declare
  v_name text;
  v_oid oid;
  v_definition text;
  v_updated text;
  v_names text[] := array[
    'branch_admin_create_cash_advance',
    'branch_admin_create_hdmf_payment',
    'branch_admin_create_other_deduction',
    'branch_admin_delete_overtime_hours',
    'branch_admin_save_cash_advance_weekly_deductions',
    'branch_admin_save_holiday_pay',
    'branch_admin_save_overtime_hours',
    'branch_admin_save_payroll_addition',
    'branch_admin_save_undertime_deduction',
    'branch_admin_save_weekly_payroll_snapshot',
    'branch_admin_update_other_deduction',
    'guest_get_weekly_payroll_data',
    'tafi_admin_create_hdmf_payment',
    'tafi_admin_create_other_deduction',
    'tafi_admin_get_weekly_payroll_data',
    'tafi_admin_save_cash_advance_weekly_deductions',
    'tafi_admin_save_other_addition',
    'tafi_admin_save_other_holiday_pay',
    'tafi_admin_save_other_overtime_hours'
  ];
begin
  foreach v_name in array v_names loop
    select p.oid into v_oid
    from pg_proc as p
    join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_name;
    if v_oid is null then
      raise exception 'Function public.% was not found', v_name;
    end if;

    v_definition := pg_get_functiondef(v_oid);
    v_updated := replace(v_definition, '_start + 6', '_start + 15');
    if v_updated = v_definition then
      raise exception 'Function public.% has no 7-day period check to update', v_name;
    end if;

    v_updated := replace(v_updated, 'jsonb_array_length(p_daily_hours) > 7', 'jsonb_array_length(p_daily_hours) > 16');
    v_updated := replace(v_updated, 'A valid payroll week of seven days or fewer is required', 'A valid payroll period of sixteen days or fewer is required');
    v_updated := replace(v_updated, 'payroll week', 'payroll period');

    if v_name in ('guest_get_weekly_payroll_data', 'tafi_admin_get_weekly_payroll_data') then
      v_definition := v_updated;
      v_updated := replace(
        v_updated,
        'and p_period_start = any(schedule.enabled_period_starts)',
        'and exists (select 1 from unnest(schedule.enabled_period_starts) as enabled_start where enabled_start between p_period_start and p_period_end)'
      );
      if v_updated = v_definition then
        raise exception 'Function public.% has no contribution schedule check to update', v_name;
      end if;
    end if;

    execute v_updated;
    v_oid := null;
  end loop;
end;
$migration$;

-- Branch Admin: is any mandatory-contribution period start inside this payroll period?
create or replace function public.branch_admin_is_contribution_period_range_enabled(
  p_session_token uuid,
  p_period_start date,
  p_period_end date
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not exists (
    select 1
    from public.branch_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  if p_period_start is null or p_period_end is null
    or p_period_end < p_period_start or p_period_end > p_period_start + 15 then
    raise exception 'Choose a valid payroll period';
  end if;

  return not exists (
    select 1
    from public.tafi_admin_contribution_month_schedule as schedule
    where schedule.month_start = date_trunc('month', p_period_start)::date
  ) or exists (
    select 1
    from public.tafi_admin_contribution_month_schedule as schedule
    cross join lateral unnest(schedule.enabled_period_starts) as enabled_start
    where schedule.month_start = date_trunc('month', p_period_start)::date
      and enabled_start between p_period_start and p_period_end
  );
end;
$function$;

-- Payroll frequency readers and setter ------------------------------------------------------
create or replace function public.tafi_admin_list_branch_payroll_settings(p_session_token uuid)
returns table(branch_id uuid, branch_name text, payroll_frequency text)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not exists (
    select 1 from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'Invalid or expired TAFI Admin session' using errcode = '28000';
  end if;

  return query
  select branch.id, branch.name, branch.payroll_frequency
  from public.branch as branch
  order by branch.name;
end;
$function$;

create or replace function public.guest_list_branch_payroll_settings(p_session_token uuid)
returns table(branch_id uuid, branch_name text, payroll_frequency text)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not exists (
    select 1 from public.guest_session as guest_session
    where guest_session.session_token = p_session_token
      and guest_session.expires_at > now()
  ) then
    raise exception 'Invalid or expired Guest session' using errcode = '28000';
  end if;

  return query
  select branch.id, branch.name, branch.payroll_frequency
  from public.branch as branch
  order by branch.name;
end;
$function$;

create or replace function public.branch_admin_get_payroll_frequency(p_session_token uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_frequency text;
begin
  select branch.payroll_frequency into v_frequency
  from public.branch_admin_session as admin_session
  join public.branch_admin as ba on ba.id = admin_session.branch_admin_id
  join public.branch as branch on branch.id = ba.branch_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();

  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  return v_frequency;
end;
$function$;

create or replace function public.tafi_admin_set_branch_payroll_frequency(
  p_session_token uuid,
  p_branch_id uuid,
  p_payroll_frequency text
)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not exists (
    select 1 from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'Invalid or expired TAFI Admin session' using errcode = '28000';
  end if;

  if p_payroll_frequency is null or p_payroll_frequency not in ('weekly', 'semi_monthly') then
    raise exception 'Payroll frequency must be weekly or semi-monthly';
  end if;

  update public.branch
  set payroll_frequency = p_payroll_frequency
  where id = p_branch_id;

  if not found then
    raise exception 'Selected branch was not found';
  end if;

  return p_payroll_frequency;
end;
$function$;

-- 3. TAFI Admin corrections ----------------------------------------------------------------
create or replace function public.tafi_admin_assert_session(p_session_token uuid)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_admin_id uuid;
begin
  select admin_session.tafi_admin_id into v_admin_id
  from public.tafi_admin_session as admin_session
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();

  if not found then
    raise exception 'Invalid or expired TAFI Admin session' using errcode = '28000';
  end if;

  return v_admin_id;
end;
$function$;

create or replace function public.tafi_admin_update_other_deduction(
  p_session_token uuid,
  p_branch_id uuid,
  p_deduction_id uuid,
  p_employee_code text,
  p_period_start date,
  p_period_end date,
  p_description text,
  p_amount numeric
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_session(p_session_token);

  if p_branch_id is null or p_deduction_id is null
    or nullif(trim(p_employee_code), '') is null
    or p_period_start is null or p_period_end is null
    or p_period_end < p_period_start or p_period_end > p_period_start + 15 then
    raise exception 'Choose a valid employee and payroll period';
  end if;
  if nullif(trim(p_description), '') is null or length(trim(p_description)) > 200 then
    raise exception 'Enter a description of up to 200 characters';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Deduction amount must be greater than zero with up to two decimal places';
  end if;
  if not exists (
    select 1 from public.employee as employee
    where employee.branch_id = p_branch_id
      and employee.employee_code = trim(p_employee_code)
  ) then
    raise exception 'Employee was not found in this branch';
  end if;

  update public.branch_employee_other_deduction
  set employee_code = trim(p_employee_code),
      period_start = p_period_start,
      period_end = p_period_end,
      description = trim(p_description),
      amount = p_amount
  where id = p_deduction_id
    and branch_id = p_branch_id;

  if not found then
    raise exception 'Other deduction was not found in this branch';
  end if;

  return true;
end;
$function$;

create or replace function public.tafi_admin_delete_other_deduction(
  p_session_token uuid,
  p_branch_id uuid,
  p_deduction_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_session(p_session_token);

  delete from public.branch_employee_other_deduction
  where id = p_deduction_id
    and branch_id = p_branch_id;

  if not found then
    raise exception 'Other deduction was not found in this branch';
  end if;

  return true;
end;
$function$;

create or replace function public.tafi_admin_update_cash_advance_loan(
  p_session_token uuid,
  p_branch_id uuid,
  p_advance_id uuid,
  p_advance_date date,
  p_advance_amount numeric
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_amount_paid numeric;
begin
  perform public.tafi_admin_assert_session(p_session_token);

  if p_advance_date is null then
    raise exception 'Enter the cash advance date';
  end if;
  if p_advance_amount is null
    or p_advance_amount <= 0
    or p_advance_amount > 9999999999.99
    or p_advance_amount <> round(p_advance_amount, 2) then
    raise exception 'Cash advance amount must be greater than zero with up to two decimal places';
  end if;

  perform 1
  from public.branch_employee_cash_advance_loan as loan
  where loan.id = p_advance_id
    and loan.branch_id = p_branch_id
  for update;

  if not found then
    raise exception 'Cash advance was not found in this branch';
  end if;

  select coalesce(sum(payment.amount), 0)
  into v_amount_paid
  from public.branch_employee_cash_advance_payment as payment
  where payment.advance_id = p_advance_id
    and payment.branch_id = p_branch_id;

  if p_advance_amount < v_amount_paid then
    raise exception 'Cash advance amount cannot be less than the % already deducted. Lower or clear the repayments first.', v_amount_paid;
  end if;

  update public.branch_employee_cash_advance_loan as loan
  set advance_date = p_advance_date,
      advance_amount = p_advance_amount
  where loan.id = p_advance_id
    and loan.branch_id = p_branch_id;

  return true;
end;
$function$;

create or replace function public.tafi_admin_delete_cash_advance_loan(
  p_session_token uuid,
  p_branch_id uuid,
  p_advance_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_session(p_session_token);

  delete from public.branch_employee_cash_advance_payment
  where advance_id = p_advance_id
    and branch_id = p_branch_id;

  delete from public.branch_employee_cash_advance_loan
  where id = p_advance_id
    and branch_id = p_branch_id;

  if not found then
    raise exception 'Cash advance was not found in this branch';
  end if;

  return true;
end;
$function$;

create or replace function public.tafi_admin_delete_hdmf_payment(
  p_session_token uuid,
  p_branch_id uuid,
  p_payment_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_session(p_session_token);

  delete from public.branch_employee_hdmf_payment
  where id = p_payment_id
    and branch_id = p_branch_id;

  if not found then
    raise exception 'HDMF repayment was not found in this branch';
  end if;

  return true;
end;
$function$;

create or replace function public.tafi_admin_delete_hdmf_loan(
  p_session_token uuid,
  p_branch_id uuid,
  p_loan_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_session(p_session_token);

  delete from public.branch_employee_hdmf_payment
  where loan_id = p_loan_id
    and branch_id = p_branch_id;

  delete from public.branch_employee_hdmf_loan
  where id = p_loan_id
    and branch_id = p_branch_id;

  if not found then
    raise exception 'HDMF loan was not found in this branch';
  end if;

  return true;
end;
$function$;

create or replace function public.tafi_admin_delete_undertime_record(
  p_session_token uuid,
  p_branch_id uuid,
  p_deduction_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_session(p_session_token);

  delete from public.branch_employee_undertime_deduction
  where id = p_deduction_id
    and branch_id = p_branch_id;

  if not found then
    raise exception 'Undertime record was not found in this branch';
  end if;

  return true;
end;
$function$;

-- Remove every overtime hour in a payroll period and its overtime pay addition.
create or replace function public.tafi_admin_delete_other_overtime_hours(
  p_session_token uuid,
  p_branch_id uuid,
  p_employee_code text,
  p_period_start date,
  p_period_end date
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_deleted_count integer;
begin
  perform public.tafi_admin_assert_session(p_session_token);

  if p_branch_id is null or nullif(trim(p_employee_code), '') is null
    or p_period_start is null or p_period_end is null
    or p_period_end < p_period_start or p_period_end > p_period_start + 15 then
    raise exception 'Choose an employee and valid payroll period';
  end if;

  delete from public.branch_employee_overtime_hours as overtime
  where overtime.branch_id = p_branch_id
    and overtime.employee_code = trim(p_employee_code)
    and overtime.overtime_date between p_period_start and p_period_end;
  get diagnostics v_deleted_count = row_count;

  delete from public.branch_employee_payroll_addition as addition
  where addition.branch_id = p_branch_id
    and addition.employee_code = trim(p_employee_code)
    and addition.addition_type = 'overtime_pay'
    and addition.period_start >= p_period_start
    and addition.period_end <= p_period_end;

  if v_deleted_count = 0 and not found then
    raise exception 'No overtime was found for this employee and payroll period';
  end if;

  return true;
end;
$function$;

-- Only the app's own session-checked calls may run these functions.
revoke execute on function public.branch_admin_is_contribution_period_range_enabled(uuid, date, date) from public, anon;
revoke execute on function public.tafi_admin_list_branch_payroll_settings(uuid) from public, anon;
revoke execute on function public.guest_list_branch_payroll_settings(uuid) from public, anon;
revoke execute on function public.branch_admin_get_payroll_frequency(uuid) from public, anon;
revoke execute on function public.tafi_admin_set_branch_payroll_frequency(uuid, uuid, text) from public, anon;
revoke execute on function public.tafi_admin_assert_session(uuid) from public, anon, authenticated;
revoke execute on function public.tafi_admin_update_other_deduction(uuid, uuid, uuid, text, date, date, text, numeric) from public, anon;
revoke execute on function public.tafi_admin_delete_other_deduction(uuid, uuid, uuid) from public, anon;
revoke execute on function public.tafi_admin_update_cash_advance_loan(uuid, uuid, uuid, date, numeric) from public, anon;
revoke execute on function public.tafi_admin_delete_cash_advance_loan(uuid, uuid, uuid) from public, anon;
revoke execute on function public.tafi_admin_delete_hdmf_payment(uuid, uuid, uuid) from public, anon;
revoke execute on function public.tafi_admin_delete_hdmf_loan(uuid, uuid, uuid) from public, anon;
revoke execute on function public.tafi_admin_delete_undertime_record(uuid, uuid, uuid) from public, anon;
revoke execute on function public.tafi_admin_delete_other_overtime_hours(uuid, uuid, text, date, date) from public, anon;
