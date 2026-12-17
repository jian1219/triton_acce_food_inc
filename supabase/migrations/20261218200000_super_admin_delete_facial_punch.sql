-- Super Admin can delete facial attendance punches to restart an employee's day (for testing or
-- fixing a wrong scan).
--
-- sa_delete_facial_punch removes the chosen punch and every later punch of that employee on that day
-- (for example deleting "Shift 1 IN" clears the whole day, so the next scan is a fresh time in).
-- Attendance saved from those scans is recalculated or removed, exactly like the existing
-- TAFI - HO Branch Admin delete. Differences from that one:
-- * Super Admin only, for any branch.
-- * Any day of an attendance period that is still open (locked periods are refused).
-- * Each delete is written to the Super Admin audit log.

CREATE OR REPLACE FUNCTION public.sa_delete_facial_punch(p_branch_id uuid, p_attendance_date date, p_employee_code text, p_punch_number smallint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_branch_id uuid;
  v_employee_id uuid;
  v_scan_state public.branch_facial_attendance_scan_state%rowtype;
  v_now_local timestamp without time zone := timezone('Asia/Manila', now());
  v_period_start date;
  v_period_end date;
  v_is_locked boolean;
  v_remaining_scans smallint;
  v_completed_pairs smallint;
  v_late_minutes integer;
  v_has_facial_log boolean;
  v_facial_log_admin_id uuid;
  v_new_status text;
begin
  perform private.require_super_admin();

  select branch.id
  into v_branch_id
  from public.branch as branch
  where branch.id = p_branch_id;
  if not found then
    raise exception 'Branch was not found';
  end if;
  if p_attendance_date is null or p_attendance_date > v_now_local::date then
    raise exception 'Choose today or an earlier day';
  end if;
  if p_punch_number is null or p_punch_number not between 1 and 4 then
    raise exception 'Select a valid facial attendance punch';
  end if;

  select bounds.start_date, bounds.end_date
  into v_period_start, v_period_end
  from public.attendance_period_bounds(p_attendance_date) as bounds;

  select coalesce(
    control.is_locked,
    v_period_end < v_now_local::date
  )
  into v_is_locked
  from (select 1) as anchor
  left join public.employee_attendance_period_control as control
    on control.branch_id = v_branch_id
    and control.period_start = v_period_start;

  if coalesce(v_is_locked, true) then
    raise exception 'This attendance period is locked';
  end if;
  if p_employee_code is null or length(trim(p_employee_code)) = 0 then
    raise exception 'Select an employee before deleting a facial punch';
  end if;

  select employee.id
  into v_employee_id
  from public.employee
  where employee.branch_id = v_branch_id
    and employee.employee_code = trim(p_employee_code);
  if not found then
    raise exception 'Employee was not found in this branch';
  end if;

  select scan_state.*
  into v_scan_state
  from public.branch_facial_attendance_scan_state as scan_state
  where scan_state.branch_id = v_branch_id
    and scan_state.employee_id = v_employee_id
    and scan_state.attendance_date = p_attendance_date
  for update;
  if not found then
    raise exception 'No facial attendance shift was found for this employee on this day';
  end if;
  if not exists (
    select 1
    from public.branch_facial_attendance_punch as punch
    where punch.branch_id = v_branch_id
      and punch.employee_id = v_employee_id
      and punch.attendance_date = p_attendance_date
      and punch.punch_number = p_punch_number
  ) then
    raise exception 'This facial attendance punch no longer exists';
  end if;

  select facial_log.recorded_by_branch_admin_id
  into v_facial_log_admin_id
  from public.branch_facial_attendance_log as facial_log
  where facial_log.branch_id = v_branch_id
    and facial_log.employee_code = trim(p_employee_code)
    and facial_log.attendance_date = p_attendance_date;
  v_has_facial_log := found;

  delete from public.branch_facial_attendance_punch as punch
  where punch.branch_id = v_branch_id
    and punch.employee_id = v_employee_id
    and punch.attendance_date = p_attendance_date
    and punch.punch_number >= p_punch_number;

  select count(*)::smallint
  into v_remaining_scans
  from public.branch_facial_attendance_punch as punch
  where punch.branch_id = v_branch_id
    and punch.employee_id = v_employee_id
    and punch.attendance_date = p_attendance_date;

  select count(*) filter (where punch.punch_type = 'out')::smallint
  into v_completed_pairs
  from public.branch_facial_attendance_punch as punch
  where punch.branch_id = v_branch_id
    and punch.employee_id = v_employee_id
    and punch.attendance_date = p_attendance_date;
  select coalesce(sum(
    greatest(
      0,
      ceil(extract(epoch from (
        timezone('Asia/Manila', punch.recorded_at)
        - case punch.shift_block
            when 1 then windows.first_start
            else windows.second_start
          end
      )) / 60)::integer
    )
  ), 0)::integer
  into v_late_minutes
  from public.branch_facial_attendance_punch as punch
  cross join lateral public.branch_facial_shift_windows(
    v_scan_state.shift,
    p_attendance_date
  ) as windows
  where punch.branch_id = v_branch_id
    and punch.employee_id = v_employee_id
    and punch.attendance_date = p_attendance_date
    and punch.punch_type = 'in';

  if v_remaining_scans = 0 then
    delete from public.branch_facial_attendance_scan_state as scan_state
    where scan_state.branch_id = v_branch_id
      and scan_state.employee_id = v_employee_id
      and scan_state.attendance_date = p_attendance_date;
  else
    update public.branch_facial_attendance_scan_state as scan_state
    set next_punch_number = p_punch_number,
      scans_completed = v_remaining_scans,
      completed_pairs = v_completed_pairs,
      late_minutes = v_late_minutes,
      is_invalid = false,
      invalidated_at = null,
      updated_at = now()
    where scan_state.branch_id = v_branch_id
      and scan_state.employee_id = v_employee_id
      and scan_state.attendance_date = p_attendance_date;
  end if;

  if v_completed_pairs = 0 then
    delete from public.branch_facial_attendance_log as facial_log
    where facial_log.branch_id = v_branch_id
      and facial_log.employee_code = trim(p_employee_code)
      and facial_log.attendance_date = p_attendance_date;
  end if;

  if v_has_facial_log then
    if v_completed_pairs = 0 then
      delete from public.employee_attendance as attendance
      where attendance.employee_id = v_employee_id
        and attendance.attendance_date = p_attendance_date
        and attendance.shift = v_scan_state.shift
        and attendance.status in ('half_day', 'present', 'present_late')
        and attendance.submitted_by = v_facial_log_admin_id
        and attendance.submitted_by_tafi_admin_id is null;
    else
      if v_scan_state.shift = '1pm-9pm' or v_completed_pairs >= 2 then
        v_new_status := case when v_late_minutes > 0 then 'present_late' else 'present' end;
      else
        v_new_status := 'half_day';
      end if;

      update public.employee_attendance as attendance
      set shift = v_scan_state.shift,
        status = v_new_status,
        late_minutes = v_late_minutes,
        updated_at = now()
      where attendance.employee_id = v_employee_id
        and attendance.attendance_date = p_attendance_date
        and attendance.status in ('half_day', 'present', 'present_late')
        and attendance.submitted_by = v_facial_log_admin_id
        and attendance.submitted_by_tafi_admin_id is null;
    end if;
  end if;

  perform private.audit('facial_punch_deleted', v_employee_id, trim(p_employee_code), jsonb_build_object(
    'branch_id', v_branch_id,
    'attendance_date', p_attendance_date,
    'from_punch_number', p_punch_number,
    'scans_left', v_remaining_scans
  ));

  return true;
end;
$function$;

revoke all on function public.sa_delete_facial_punch(uuid, date, text, smallint) from public, anon;
grant execute on function public.sa_delete_facial_punch(uuid, date, text, smallint) to authenticated;
