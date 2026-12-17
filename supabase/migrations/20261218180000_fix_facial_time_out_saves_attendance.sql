-- Fix: automatic (facial) attendance never saved a time-out, so late minutes were never recorded.
--
-- branch_admin_mark_facial_attendance wrote the attendance row with `p_shift`, a name that does
-- not exist in the function. Every time-out scan failed with "column p_shift does not exist",
-- so the employee_attendance row (status Present / Present (Late) / Half day and the late
-- minutes counted at time-in) was never written. Time-ins worked, which is why the tablet still
-- showed "Time in · Late".
--
-- The only change is `p_shift` -> `v_resolved_shift` (the shift worked out from the first scan).
-- Late minutes are counted from the shift start to the time-in scan with no cap, so 30 minutes,
-- 1 hour or more late is recorded as long as the employee times in before the shift block ends.

CREATE OR REPLACE FUNCTION public.branch_admin_mark_facial_attendance(p_session_token uuid, p_attendance_date date, p_employee_code text)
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
begin
  select branch_admin.id, branch_admin.branch_id
  into v_admin_id, v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin
    on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();

  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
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

  select employee.id, employee.daily_rate
  into v_employee_id, v_daily_rate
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

    v_resolved_shift := public.branch_facial_attendance_shift_for_time(v_now_local);
    if v_resolved_shift is null then
      raise exception 'The system could not determine a shift from this scan time. Scan during a shift entry window or contact the Branch Admin';
    end if;

    select *
    into v_shift_windows
    from public.branch_facial_shift_windows(v_resolved_shift, p_attendance_date);

    v_next_punch_number := 1;
    if v_shift_windows.second_start is not null
      and v_now_local >= v_shift_windows.first_end + interval '15 minutes' then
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
    v_window_start := v_shift_start - interval '15 minutes';
    v_window_end := case
      when v_shift_block = 1 then v_shift_windows.first_end
      else v_shift_windows.second_end
    end;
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
    end - interval '15 minutes';
    v_window_end := case
      when v_shift_block = 1 and v_resolved_shift = '1pm-9pm'
        then p_attendance_date + time '23:30'
      when v_shift_block = 1
        then v_shift_windows.first_end + interval '15 minutes'
      when v_resolved_shift in (
        '9am-2pm | 6pm-9pm',
        '11am-4pm | 6pm-9pm'
      ) then p_attendance_date + time '23:30'
      else v_shift_windows.second_end + interval '15 minutes'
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
