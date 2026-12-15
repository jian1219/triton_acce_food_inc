-- Mandatory contribution schedule per payroll frequency.
-- Weekly branches keep using enabled_period_starts (one entry per weekly period).
-- Semi-monthly branches use enabled_semi_monthly_period_starts: the 1st and/or the 16th of the month.
-- A month with no saved schedule, or no saved semi-monthly choice, applies contributions to every period.

alter table public.tafi_admin_contribution_month_schedule
  add column if not exists enabled_semi_monthly_period_starts date[];

-- Is the mandatory contribution on for this branch's payroll period?
create or replace function public.contribution_period_enabled_for_branch(
  p_branch_id uuid,
  p_period_start date,
  p_period_end date
)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_frequency text;
  v_schedule public.tafi_admin_contribution_month_schedule%rowtype;
begin
  select branch.payroll_frequency into v_frequency
  from public.branch as branch
  where branch.id = p_branch_id;

  select schedule.* into v_schedule
  from public.tafi_admin_contribution_month_schedule as schedule
  where schedule.month_start = date_trunc('month', p_period_start)::date;

  if not found then
    return true;
  end if;

  if v_frequency = 'semi_monthly' then
    return v_schedule.enabled_semi_monthly_period_starts is null
      or p_period_start = any(v_schedule.enabled_semi_monthly_period_starts);
  end if;

  return exists (
    select 1
    from unnest(v_schedule.enabled_period_starts) as enabled_start
    where enabled_start between p_period_start and p_period_end
  );
end;
$function$;

-- TAFI Admin and Guest payroll data: use the branch-aware check.
do $migration$
declare
  v_name text;
  v_definition text;
  v_updated text;
begin
  foreach v_name in array array['tafi_admin_get_weekly_payroll_data', 'guest_get_weekly_payroll_data'] loop
    v_definition := pg_get_functiondef(format('public.%I(uuid, uuid, date, date)', v_name)::regprocedure);
    v_updated := replace(
      v_definition,
      'and exists (select 1 from unnest(schedule.enabled_period_starts) as enabled_start where enabled_start between p_period_start and p_period_end)',
      'and public.contribution_period_enabled_for_branch(p_branch_id, p_period_start, p_period_end)'
    );
    if v_updated = v_definition then
      raise exception 'Function public.% has no contribution schedule check to update', v_name;
    end if;
    execute v_updated;
  end loop;
end;
$migration$;

-- Branch Admin payroll and payslip check.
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
declare
  v_branch_id uuid;
begin
  select ba.branch_id into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as ba on ba.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();

  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  if p_period_start is null or p_period_end is null
    or p_period_end < p_period_start or p_period_end > p_period_start + 15 then
    raise exception 'Choose a valid payroll period';
  end if;

  return public.contribution_period_enabled_for_branch(v_branch_id, p_period_start, p_period_end);
end;
$function$;

-- Both schedules for one month (no rows when the month has never been saved).
create or replace function public.tafi_admin_get_contribution_schedule(
  p_session_token uuid,
  p_month_start date
)
returns table(enabled_period_starts date[], enabled_semi_monthly_period_starts date[])
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_session(p_session_token);

  if p_month_start is null or p_month_start <> date_trunc('month', p_month_start)::date then
    raise exception 'Choose a valid month';
  end if;

  return query
  select schedule.enabled_period_starts, schedule.enabled_semi_monthly_period_starts
  from public.tafi_admin_contribution_month_schedule as schedule
  where schedule.month_start = p_month_start;
end;
$function$;

-- Save the semi-monthly schedule: which of the two periods (1st–15th, 16th–end) deduct contributions.
create or replace function public.tafi_admin_save_semi_monthly_contribution_schedule(
  p_session_token uuid,
  p_month_start date,
  p_enabled_period_starts date[]
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_admin_id uuid;
  v_month_end date;
begin
  v_admin_id := public.tafi_admin_assert_session(p_session_token);

  if p_month_start is null or p_month_start <> date_trunc('month', p_month_start)::date
    or p_enabled_period_starts is null then
    raise exception 'Choose a valid month and contribution schedule';
  end if;

  if exists (
    select 1 from unnest(p_enabled_period_starts) as enabled_start
    where enabled_start is null or enabled_start not in (p_month_start, p_month_start + 15)
  ) then
    raise exception 'Semi-monthly contribution periods must start on the 1st or the 16th of the month';
  end if;

  v_month_end := (p_month_start + interval '1 month - 1 day')::date;

  -- A new month row keeps every weekly period on, as an unsaved month would.
  insert into public.tafi_admin_contribution_month_schedule (
    month_start, enabled_period_starts, enabled_semi_monthly_period_starts,
    updated_by_tafi_admin_id, updated_at
  )
  values (
    p_month_start,
    array(
      select day::date
      from generate_series(p_month_start, v_month_end, interval '1 day') as day
      where day::date = p_month_start or extract(dow from day) = 0
      order by day
    ),
    array(select distinct enabled_start from unnest(p_enabled_period_starts) as enabled_start order by 1),
    v_admin_id,
    now()
  )
  on conflict (month_start) do update
  set enabled_semi_monthly_period_starts = excluded.enabled_semi_monthly_period_starts,
    updated_by_tafi_admin_id = excluded.updated_by_tafi_admin_id,
    updated_at = now();

  return true;
end;
$function$;

revoke execute on function public.contribution_period_enabled_for_branch(uuid, date, date) from public, anon, authenticated;
revoke execute on function public.tafi_admin_get_contribution_schedule(uuid, date) from public, anon;
revoke execute on function public.tafi_admin_save_semi_monthly_contribution_schedule(uuid, date, date[]) from public, anon;
grant execute on function public.tafi_admin_get_contribution_schedule(uuid, date) to authenticated;
grant execute on function public.tafi_admin_save_semi_monthly_contribution_schedule(uuid, date, date[]) to authenticated;
grant execute on function public.branch_admin_is_contribution_period_range_enabled(uuid, date, date) to authenticated;
