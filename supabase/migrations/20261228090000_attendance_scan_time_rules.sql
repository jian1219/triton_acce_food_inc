-- Scan time rules for face attendance (tablet and phone), set by the Super Admin
-- (Control Center > Shift schedules > Scan time rules). One set of rules for every branch.
--
-- Before, the times were written into the functions: time in from 15 minutes before a part of a
-- shift starts until that part ends, time out from 15 minutes before it ends, the break time out
-- (first part of a split shift) until 15 minutes after, and the last time out until 11:30 PM.
-- Those stay the defaults, so nothing changes until the Super Admin saves other values.
--
-- * in_opens_minutes: time in opens this many minutes before each part starts.
-- * in_closes_minutes: time in closes this many minutes after the part starts; null = when the
--   part ends (as before). Late minutes still count from the start.
-- * out_opens_minutes: time out opens this many minutes before each part ends.
-- * break_out_closes_minutes: the break time out closes this many minutes after the first part ends.
-- * last_out_until: the last time out of the day is allowed until this time.
--
-- One small change in behavior: an employee of a split shift with no scan yet goes straight to
-- the second part's time in once the first part's time in has closed (before: 15 minutes after
-- the first part ended; in between, the scan was refused).

create table public.attendance_scan_rule (
  id boolean primary key default true,
  in_opens_minutes integer not null default 15,
  in_closes_minutes integer,
  out_opens_minutes integer not null default 15,
  break_out_closes_minutes integer not null default 15,
  last_out_until time not null default time '23:30',
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint attendance_scan_rule_one_row check (id),
  constraint attendance_scan_rule_in_opens check (in_opens_minutes between 0 and 240),
  constraint attendance_scan_rule_in_closes check (in_closes_minutes is null or in_closes_minutes between 0 and 720),
  constraint attendance_scan_rule_out_opens check (out_opens_minutes between 0 and 240),
  constraint attendance_scan_rule_break_out check (break_out_closes_minutes between 0 and 240),
  constraint attendance_scan_rule_last_out check (last_out_until >= time '12:00')
);
alter table public.attendance_scan_rule enable row level security;
insert into public.attendance_scan_rule (id) values (true);

create function private.attendance_scan_rules()
returns table (in_opens_minutes integer, in_closes_minutes integer, out_opens_minutes integer,
  break_out_closes_minutes integer, last_out_until time)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(r.in_opens_minutes, 15), r.in_closes_minutes, coalesce(r.out_opens_minutes, 15),
    coalesce(r.break_out_closes_minutes, 15), coalesce(r.last_out_until, time '23:30')
  from (select 1) as anchor
  left join public.attendance_scan_rule r on r.id;
$$;

-- When time in for a part closes: its end, or earlier when the rules limit it.
create function private.attendance_scan_in_closes(
  p_start timestamp without time zone, p_end timestamp without time zone, p_closes_minutes integer)
returns timestamp without time zone
language sql
immutable
set search_path = ''
as $$
  select case when p_closes_minutes is null then p_end
    else least(p_end, p_start + make_interval(mins => p_closes_minutes)) end;
$$;

-- For the attendance screens (labels such as "OUT by 11:30 PM").
create function public.get_attendance_scan_rules()
returns table (in_opens_minutes integer, in_closes_minutes integer, out_opens_minutes integer,
  break_out_closes_minutes integer, last_out_until time, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.in_opens_minutes, r.in_closes_minutes, r.out_opens_minutes, r.break_out_closes_minutes,
    r.last_out_until, (select a.updated_at from public.attendance_scan_rule a where a.id)
  from private.attendance_scan_rules() r;
$$;

-- Super Admin: save the rules.
create function public.sa_save_attendance_scan_rules(
  p_in_opens_minutes integer,
  p_in_closes_minutes integer,
  p_out_opens_minutes integer,
  p_break_out_closes_minutes integer,
  p_last_out_until time
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_latest_end time;
  v_before jsonb;
begin
  perform private.require_super_admin();
  if p_in_opens_minutes is null or p_in_opens_minutes not between 0 and 240 then
    raise exception 'Time in can open 0 to 240 minutes before the shift starts' using errcode = '22023';
  end if;
  if p_in_closes_minutes is not null and p_in_closes_minutes not between 0 and 720 then
    raise exception 'Time in can close 0 to 720 minutes after the shift starts' using errcode = '22023';
  end if;
  if p_out_opens_minutes is null or p_out_opens_minutes not between 0 and 240 then
    raise exception 'Time out can open 0 to 240 minutes before the shift ends' using errcode = '22023';
  end if;
  if p_break_out_closes_minutes is null or p_break_out_closes_minutes not between 0 and 240 then
    raise exception 'The break time out can close 0 to 240 minutes after the first part ends' using errcode = '22023';
  end if;
  if p_last_out_until is null or date_trunc('minute', p_last_out_until) <> p_last_out_until then
    raise exception 'Give the last time out in whole minutes' using errcode = '22023';
  end if;

  select max(coalesce(s.second_end, s.first_end))
  into v_latest_end
  from public.branch_attendance_shift bs
  join public.attendance_shift s on s.code = bs.shift_code;
  if v_latest_end is not null and p_last_out_until <= v_latest_end then
    raise exception 'The last time out must be later than % (the latest end of a branch shift)',
      private.attendance_time_label(v_latest_end) using errcode = '22023';
  end if;
  if p_last_out_until < time '12:00' then
    raise exception 'The last time out must be noon or later' using errcode = '22023';
  end if;

  select to_jsonb(r) - 'id' - 'updated_at' - 'updated_by' into v_before from public.attendance_scan_rule r where r.id;

  insert into public.attendance_scan_rule (id, in_opens_minutes, in_closes_minutes, out_opens_minutes,
    break_out_closes_minutes, last_out_until, updated_at, updated_by)
  values (true, p_in_opens_minutes, p_in_closes_minutes, p_out_opens_minutes,
    p_break_out_closes_minutes, p_last_out_until, now(), auth.uid())
  on conflict (id) do update set
    in_opens_minutes = excluded.in_opens_minutes,
    in_closes_minutes = excluded.in_closes_minutes,
    out_opens_minutes = excluded.out_opens_minutes,
    break_out_closes_minutes = excluded.break_out_closes_minutes,
    last_out_until = excluded.last_out_until,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  perform private.audit('attendance_scan_rules_changed', null, 'Scan time rules', jsonb_build_object(
    'before', v_before,
    'after', jsonb_build_object('in_opens_minutes', p_in_opens_minutes, 'in_closes_minutes', p_in_closes_minutes,
      'out_opens_minutes', p_out_opens_minutes, 'break_out_closes_minutes', p_break_out_closes_minutes,
      'last_out_until', p_last_out_until)));
end;
$$;

-- A branch shift must end before the last time out.
do $mig$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.sa_save_branch_shift(uuid, text, time, time, time, time)'::regprocedure);
  v_new := replace(v_def,
    'A shift must end by 11:00 PM (the last time out is allowed until 11:30 PM)',
    'A shift must end by 11:00 PM');
  v_new := replace(v_new,
    '  v_code := private.attendance_shift_code(',
    '  if coalesce(p_second_end, p_first_end) >= (select r.last_out_until from private.attendance_scan_rules() r) then
    raise exception ''A shift must end before the last time out (%, Control Center > Shift schedules > Scan time rules)'',
      private.attendance_time_label((select r.last_out_until from private.attendance_scan_rules() r)) using errcode = ''22023'';
  end if;

  v_code := private.attendance_shift_code(');
  if v_new = v_def or v_new !~ 'Scan time rules' or v_new ~ '11:30 PM' then
    raise exception 'sa_save_branch_shift was not changed as expected';
  end if;
  execute v_new;
end;
$mig$;

-- The scan functions, as they were, with the fixed times replaced by the rules.
CREATE OR REPLACE FUNCTION public.branch_facial_attendance_shift_for_time(p_branch_id uuid, p_now_local timestamp without time zone)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select blocks.code
  from public.branch_attendance_shift bs
  join public.attendance_shift s on s.code = bs.shift_code
  cross join lateral (values (s.code, s.first_start, s.first_end), (s.code, s.second_start, s.second_end)) as blocks(code, starts, ends)
  where bs.branch_id = p_branch_id
    and blocks.starts is not null
    and p_now_local >= p_now_local::date + blocks.starts
      - make_interval(mins => (select r.in_opens_minutes from private.attendance_scan_rules() r))
    and p_now_local::time <= blocks.ends
  order by blocks.starts desc, bs.sort_order, s.code
  limit 1;
$function$
;

CREATE OR REPLACE FUNCTION public.branch_expire_facial_attendance_scans(p_branch_id uuid, p_attendance_date date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_period_start date;
  v_period_end date;
  v_is_locked boolean;
  v_now_local timestamp without time zone := timezone('Asia/Manila', now());
  v_rules record;
begin
  select bounds.start_date, bounds.end_date
  into v_period_start, v_period_end
  from public.attendance_period_bounds(p_attendance_date) as bounds;

  select coalesce(
    control.is_locked,
    v_period_end < timezone('Asia/Manila', now())::date
  )
  into v_is_locked
  from (select 1) as anchor
  left join public.employee_attendance_period_control as control
    on control.branch_id = p_branch_id
    and control.period_start = v_period_start;

  if coalesce(v_is_locked, true) then
    return;
  end if;

  select * into v_rules from private.attendance_scan_rules();

  with scan_state_windows as (
    select scan_state.branch_id, scan_state.employee_id, scan_state.attendance_date,
      scan_state.shift, scan_state.next_punch_number, windows.first_end, windows.second_end
    from public.branch_facial_attendance_scan_state as scan_state
    cross join lateral public.branch_facial_shift_windows(
      scan_state.shift, scan_state.attendance_date
    ) as windows
    where scan_state.branch_id = p_branch_id
      and scan_state.attendance_date = p_attendance_date
      and scan_state.is_invalid = false
  ), expired as (
    update public.branch_facial_attendance_scan_state as scan_state
    set is_invalid = true,
      invalidated_at = now(),
      updated_at = now()
    from scan_state_windows as windows
    where scan_state.branch_id = windows.branch_id
      and scan_state.employee_id = windows.employee_id
      and scan_state.attendance_date = windows.attendance_date
      and (
        (windows.next_punch_number = 2
          and v_now_local > case
            when public.attendance_shift_is_single(windows.shift)
              then windows.attendance_date + v_rules.last_out_until
            else windows.first_end + make_interval(mins => v_rules.break_out_closes_minutes)
          end)
        or (windows.next_punch_number = 4
          and v_now_local > case
            when public.attendance_shift_is_split(windows.shift) then windows.attendance_date + v_rules.last_out_until
            else windows.second_end + make_interval(mins => v_rules.break_out_closes_minutes)
          end)
      )
    returning scan_state.employee_id, scan_state.attendance_date
  )
  update public.employee_attendance as attendance
  set status = 'not_marked',
    shift = null,
    late_minutes = 0,
    updated_at = now()
  from expired
  where attendance.employee_id = expired.employee_id
    and attendance.attendance_date = expired.attendance_date
    and attendance.status = 'half_day';

  with missed_first_shift as (
    select scan_state.branch_id, scan_state.employee_id, scan_state.attendance_date
    from public.branch_facial_attendance_scan_state as scan_state
    cross join lateral public.branch_facial_shift_windows(
      scan_state.shift, scan_state.attendance_date
    ) as windows
    where scan_state.branch_id = p_branch_id
      and scan_state.attendance_date = p_attendance_date
      and scan_state.is_invalid = false
      and scan_state.next_punch_number = 1
      and scan_state.scans_completed = 0
      and windows.second_start is not null
      and v_now_local > private.attendance_scan_in_closes(windows.first_start, windows.first_end, v_rules.in_closes_minutes)
  )
  update public.branch_facial_attendance_scan_state as scan_state
  set next_punch_number = 3,
    updated_at = now()
  from missed_first_shift
  where scan_state.branch_id = p_branch_id
    and scan_state.employee_id = missed_first_shift.employee_id
    and scan_state.attendance_date = missed_first_shift.attendance_date;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.facial_mark_attendance(p_branch_id uuid, p_admin_id uuid, p_attendance_date date, p_employee_code text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin_id uuid;
  v_branch_id uuid;
  v_employee_id uuid;
  v_now_local timestamp without time zone := timezone('Asia/Manila', now());
  v_period_start date;
  v_period_end date;
  v_is_locked boolean;
  v_resolved_shift text;
  v_assigned_shift text;
  v_shift_windows record;
  v_scan_state public.branch_facial_attendance_scan_state%rowtype;
  v_has_state boolean;
  v_has_attendance boolean;
  v_existing_attendance_status text;
  v_next_punch_number smallint;
  v_shift_block smallint;
  v_punch_type text;
  v_shift_start timestamp without time zone;
  v_window_start timestamp without time zone;
  v_window_end timestamp without time zone;
  v_late_minutes integer := 0;
  v_scans_completed smallint;
  v_completed_pairs smallint;
  v_new_status text;
  v_attendance_late_minutes integer;
  v_daily_rate numeric;
  v_affected_rows integer;
  v_rules record;
begin
  v_admin_id := p_admin_id;
  select * into v_rules from private.attendance_scan_rules();
  v_branch_id := p_branch_id;
  if p_attendance_date is distinct from timezone('Asia/Manila', now())::date then
    raise exception 'Facial attendance can only mark today';
  end if;
  if not exists (
    select 1
    from public.branch_attendance_input_mode as mode
    where mode.branch_id = v_branch_id
      and mode.attendance_date = p_attendance_date
      and mode.mode = 'facial'
  ) then
    raise exception 'Automatic facial attendance is not active for today';
  end if;
  select bounds.start_date, bounds.end_date
  into v_period_start, v_period_end
  from public.attendance_period_bounds(p_attendance_date) as bounds;

  select coalesce(
    control.is_locked,
    v_period_end < timezone('Asia/Manila', now())::date
  )
  into v_is_locked
  from (select 1) as anchor
  left join public.employee_attendance_period_control as control
    on control.branch_id = v_branch_id
    and control.period_start = v_period_start;

  if coalesce(v_is_locked, true) then
    raise exception 'This attendance period is locked';
  end if;

  select employee.id, employee.daily_rate, employee.assigned_shift
  into v_employee_id, v_daily_rate, v_assigned_shift
  from public.employee
  where employee.branch_id = v_branch_id
    and employee.employee_code = trim(p_employee_code)
    and employee.employment_status = 'active';

  if not found then
    raise exception 'Active employee was not found in this branch';
  end if;
  if not exists (
    select 1
    from public.branch_employee_face_template as template
    where template.branch_id = v_branch_id
      and template.employee_id = v_employee_id
  ) then
    raise exception 'This employee does not have a face enrollment';
  end if;
  if exists (
    select 1
    from public.branch_employee_leave_request as leave_request
    where leave_request.branch_id = v_branch_id
      and leave_request.employee_code = trim(p_employee_code)
      and leave_request.status = 'approved'
      and p_attendance_date between leave_request.start_date and leave_request.end_date
  ) then
    raise exception 'This employee has approved leave for today';
  end if;

  perform public.branch_expire_facial_attendance_scans(v_branch_id, p_attendance_date);

  select scan_state.*
  into v_scan_state
  from public.branch_facial_attendance_scan_state as scan_state
  where scan_state.branch_id = v_branch_id
    and scan_state.employee_id = v_employee_id
    and scan_state.attendance_date = p_attendance_date
  for update;
  v_has_state := found;

  select attendance.status
  into v_existing_attendance_status
  from public.employee_attendance as attendance
  where attendance.employee_id = v_employee_id
    and attendance.attendance_date = p_attendance_date
  for update;
  v_has_attendance := found;

  if not v_has_state then
    if v_has_attendance and v_existing_attendance_status <> 'not_marked' then
      return 'already_recorded';
    end if;
    if exists (
      select 1
      from public.branch_facial_attendance_log as facial_log
      where facial_log.branch_id = v_branch_id
        and facial_log.employee_code = trim(p_employee_code)
        and facial_log.attendance_date = p_attendance_date
    ) then
      return 'already_recorded';
    end if;

    -- Use the shift the Branch Admin assigned. Only guess from the scan time when none is set.
    v_resolved_shift := coalesce(
      v_assigned_shift,
      public.branch_facial_attendance_shift_for_time(v_branch_id, v_now_local)
    );
    if v_resolved_shift is null then
      raise exception 'The system could not determine a shift from this scan time. Scan during a shift entry window or contact the Branch Admin';
    end if;

    select *
    into v_shift_windows
    from public.branch_facial_shift_windows(v_resolved_shift, p_attendance_date);

    v_next_punch_number := 1;
    -- Time in for the first part has closed: go straight to the second part's time in.
    if v_shift_windows.second_start is not null
      and v_now_local > private.attendance_scan_in_closes(
        v_shift_windows.first_start, v_shift_windows.first_end, v_rules.in_closes_minutes) then
      v_next_punch_number := 3;
    end if;

    insert into public.branch_facial_attendance_scan_state (
      branch_id, employee_id, employee_code, attendance_date, shift,
      next_punch_number, created_by_branch_admin_id, updated_by_branch_admin_id
    )
    values (
      v_branch_id, v_employee_id, trim(p_employee_code), p_attendance_date, v_resolved_shift,
      v_next_punch_number, v_admin_id, v_admin_id
    )
    on conflict (branch_id, employee_id, attendance_date) do nothing;

    select scan_state.*
    into v_scan_state
    from public.branch_facial_attendance_scan_state as scan_state
    where scan_state.branch_id = v_branch_id
      and scan_state.employee_id = v_employee_id
      and scan_state.attendance_date = p_attendance_date
    for update;
    v_resolved_shift := v_scan_state.shift;

    select *
    into v_shift_windows
    from public.branch_facial_shift_windows(v_resolved_shift, p_attendance_date);
  else
    v_resolved_shift := v_scan_state.shift;

    select *
    into v_shift_windows
    from public.branch_facial_shift_windows(v_resolved_shift, p_attendance_date);
  end if;

  if v_scan_state.is_invalid then
    return 'invalid';
  end if;
  if v_scan_state.next_punch_number = 5 then
    return 'already_recorded';
  end if;

  if v_scan_state.completed_pairs = 0
    and v_has_attendance
    and v_existing_attendance_status <> 'not_marked' then
    return 'already_recorded';
  end if;
  if v_scan_state.completed_pairs > 0
    and v_has_attendance
    and v_existing_attendance_status not in ('half_day', 'present', 'present_late') then
    raise exception 'Attendance was changed by an administrator; ask TAFI Admin to review before scanning again';
  end if;

  v_next_punch_number := v_scan_state.next_punch_number;
  if v_next_punch_number in (1, 3) then
    v_punch_type := 'in';
    v_shift_block := case when v_next_punch_number = 1 then 1 else 2 end;
    v_shift_start := case
      when v_shift_block = 1 then v_shift_windows.first_start
      else v_shift_windows.second_start
    end;
    v_window_start := v_shift_start - make_interval(mins => v_rules.in_opens_minutes);
    v_window_end := private.attendance_scan_in_closes(
      v_shift_start,
      case when v_shift_block = 1 then v_shift_windows.first_end else v_shift_windows.second_end end,
      v_rules.in_closes_minutes);
    if v_window_start is null or v_window_end is null then
      raise exception 'This shift does not have another scan-in period';
    end if;
    if v_now_local > v_window_end then
      raise exception 'The scan-in window for shift % has ended', v_shift_block;
    end if;
    v_late_minutes := greatest(
      0,
      ceil(extract(epoch from (v_now_local - v_shift_start)) / 60)::integer
    );
  else
    v_punch_type := 'out';
    v_shift_block := case when v_next_punch_number = 2 then 1 else 2 end;
    v_window_start := case
      when v_shift_block = 1 then v_shift_windows.first_end
      else v_shift_windows.second_end
    end - make_interval(mins => v_rules.out_opens_minutes);
    v_window_end := case
      when v_shift_block = 1 and public.attendance_shift_is_single(v_resolved_shift)
        then p_attendance_date + v_rules.last_out_until
      when v_shift_block = 1
        then v_shift_windows.first_end + make_interval(mins => v_rules.break_out_closes_minutes)
      when public.attendance_shift_is_split(v_resolved_shift) then p_attendance_date + v_rules.last_out_until
      else v_shift_windows.second_end + make_interval(mins => v_rules.break_out_closes_minutes)
    end;
    if v_window_start is null or v_window_end is null then
      raise exception 'This shift does not have another scan-out period';
    end if;
  end if;

  if v_now_local < v_window_start or v_now_local > v_window_end then
    raise exception 'The required shift % scan-% window is % to % Manila time',
      v_shift_block, upper(v_punch_type), v_window_start, v_window_end;
  end if;

  insert into public.branch_facial_attendance_punch (
    branch_id, employee_id, attendance_date, punch_number, shift_block,
    punch_type, recorded_by_branch_admin_id
  )
  values (
    v_branch_id, v_employee_id, p_attendance_date, v_next_punch_number,
    v_shift_block, v_punch_type, v_admin_id
  );

  v_scans_completed := v_scan_state.scans_completed + 1;
  v_completed_pairs := v_scan_state.completed_pairs
    + case when v_punch_type = 'out' then 1 else 0 end;

  update public.branch_facial_attendance_scan_state as scan_state
  set next_punch_number = case v_next_punch_number
      when 1 then 2
      when 2 then case when v_shift_windows.required_scans = 2 then 5 else 3 end
      when 3 then 4
      when 4 then 5
    end,
    scans_completed = v_scans_completed,
    completed_pairs = v_completed_pairs,
    late_minutes = scan_state.late_minutes + v_late_minutes,
    updated_by_branch_admin_id = v_admin_id,
    updated_at = now()
  where scan_state.branch_id = v_branch_id
    and scan_state.employee_id = v_employee_id
    and scan_state.attendance_date = p_attendance_date;

  if v_punch_type = 'in' then
    return case when v_late_minutes > 0 then 'scan_in_recorded_late' else 'scan_in_recorded' end;
  end if;

  if v_shift_windows.required_scans = 2 or v_completed_pairs >= 2 then
    v_new_status := case
      when v_scan_state.late_minutes + v_late_minutes > 0 then 'present_late'
      else 'present'
    end;
    v_attendance_late_minutes := v_scan_state.late_minutes + v_late_minutes;
  else
    v_new_status := 'half_day';
    v_attendance_late_minutes := v_scan_state.late_minutes + v_late_minutes;
  end if;

  insert into public.employee_attendance (
    employee_id, attendance_date, shift, status, late_minutes,
    daily_rate_snapshot, submitted_by, updated_at
  )
  values (
    v_employee_id, p_attendance_date, v_resolved_shift, v_new_status,
    v_attendance_late_minutes, v_daily_rate, v_admin_id, now()
  )
  on conflict (employee_id, attendance_date) do update
  set shift = excluded.shift,
    status = excluded.status,
    late_minutes = excluded.late_minutes,
    daily_rate_snapshot = excluded.daily_rate_snapshot,
    submitted_by = excluded.submitted_by,
    updated_at = now()
  where public.employee_attendance.status = 'not_marked'
    or (
      public.employee_attendance.status = 'half_day'
      and v_new_status in ('present', 'present_late')
    );

  get diagnostics v_affected_rows = row_count;
  if v_affected_rows = 0 then
    raise exception 'Attendance was changed by an administrator; ask TAFI Admin to review';
  end if;

  insert into public.branch_facial_attendance_log (
    branch_id, employee_code, attendance_date, recorded_by_branch_admin_id
  )
  values (v_branch_id, trim(p_employee_code), p_attendance_date, v_admin_id)
  on conflict (branch_id, employee_code, attendance_date) do update
  set recorded_by_branch_admin_id = excluded.recorded_by_branch_admin_id,
    recorded_at = now();

  if v_completed_pairs = 1 then
    insert into public.branch_employee_attendance_submission (
      branch_id, branch_name, submitted_by_role, submitted_by_id,
      submitted_by_name, attendance_date, employee_count
    )
    select branch.id, branch.name, 'Branch Admin', branch_admin.id,
      branch_admin.name, p_attendance_date, 1
    from public.branch
    join public.branch_admin on branch_admin.id = v_admin_id
      and branch_admin.branch_id = branch.id
    where branch.id = v_branch_id;
  end if;

  return v_new_status;
end;
$function$
;

revoke all on function private.attendance_scan_rules() from public, anon, authenticated;
revoke all on function private.attendance_scan_in_closes(timestamp without time zone, timestamp without time zone, integer) from public, anon, authenticated;
revoke all on function public.get_attendance_scan_rules() from public, anon;
revoke all on function public.sa_save_attendance_scan_rules(integer, integer, integer, integer, time) from public, anon;
grant execute on function public.get_attendance_scan_rules() to authenticated;
grant execute on function public.sa_save_attendance_scan_rules(integer, integer, integer, integer, time) to authenticated;
