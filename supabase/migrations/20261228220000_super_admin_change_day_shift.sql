-- Super Admin: change the shift an employee is counted with on a day, even after they have scanned.
--
-- The first scan of a day fixes that day's shift. When it was the wrong one (the schedule changed
-- later that day, or the assigned shift was wrong) the late minutes were wrong too, and the day
-- could become invalid because the wrong shift's time out was missed. Changing it keeps the scan
-- times and works the rest out again: which part of the shift each scan belongs to, late minutes,
-- the next scan, and the attendance record. It can also become the employee's usual shift.

create function private.attendance_day_locked(p_branch_id uuid, p_date date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Same rule as public.attendance_period_lock_guard.
  select coalesce(
    (select control.is_locked from public.employee_attendance_period_control as control
     where control.branch_id = p_branch_id and control.period_start = bounds.start_date
       and control.access_mode = public.attendance_period_access_mode_for_branch(p_branch_id)),
    bounds.end_date < timezone('Asia/Manila', now())::date)
  from public.attendance_period_bounds_for_branch(p_date, p_branch_id) as bounds;
$$;
revoke all on function private.attendance_day_locked(uuid, date) from public, anon, authenticated;

create function public.sa_get_day_shift(p_branch_id uuid, p_attendance_date date, p_employee_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee;
begin
  perform private.require_super_admin();
  select * into v_employee from public.employee e where e.branch_id = p_branch_id and e.employee_code = btrim(p_employee_code);
  if not found then
    raise exception 'Employee was not found in this branch' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'usual', v_employee.assigned_shift,
    'today', (select s.shift from public.branch_facial_attendance_scan_state s
      where s.branch_id = p_branch_id and s.employee_id = v_employee.id and s.attendance_date = p_attendance_date),
    'locked', private.attendance_day_locked(p_branch_id, p_attendance_date),
    'shifts', (select coalesce(jsonb_agg(bs.shift_code order by bs.sort_order, bs.shift_code), '[]'::jsonb)
      from public.branch_attendance_shift bs where bs.branch_id = p_branch_id),
    'scans', (select coalesce(jsonb_agg(jsonb_build_object('type', p.punch_type, 'at', p.recorded_at) order by p.punch_number), '[]'::jsonb)
      from public.branch_facial_attendance_punch p
      where p.branch_id = p_branch_id and p.employee_id = v_employee.id and p.attendance_date = p_attendance_date));
end;
$$;

create function public.sa_change_day_shift(
  p_branch_id uuid, p_attendance_date date, p_employee_code text, p_shift text, p_make_usual boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employee;
  v_state public.branch_facial_attendance_scan_state;
  v_windows record;
  v_count integer;
  v_first integer;
  v_last integer;
  v_last_type text;
  v_pairs integer;
  v_late integer;
  v_first_in timestamp;
  v_status text;
  v_rows integer;
  v_day boolean := false;
begin
  perform private.require_super_admin();
  if p_attendance_date is null or p_attendance_date > timezone('Asia/Manila', now())::date then
    raise exception 'Choose today or an earlier day' using errcode = '22023';
  end if;
  if not exists (select 1 from public.branch_attendance_shift bs where bs.branch_id = p_branch_id and bs.shift_code = p_shift) then
    raise exception 'Choose one of this branch''s shifts' using errcode = '22023';
  end if;
  select * into v_employee from public.employee e
  where e.branch_id = p_branch_id and e.employee_code = btrim(p_employee_code) and e.employment_status = 'active'
  for update;
  if not found then
    raise exception 'Active employee was not found in this branch' using errcode = '22023';
  end if;

  select * into v_state from public.branch_facial_attendance_scan_state s
  where s.branch_id = p_branch_id and s.employee_id = v_employee.id and s.attendance_date = p_attendance_date
  for update;

  if found and v_state.shift is distinct from p_shift then
    v_day := true;
    if private.attendance_day_locked(p_branch_id, p_attendance_date) then
      raise exception 'This attendance period is locked. Request TAFI Admin to unlock it.' using errcode = '55000';
    end if;
    select * into v_windows from public.branch_facial_shift_windows(p_shift, p_attendance_date);

    select count(*), min(timezone('Asia/Manila', p.recorded_at)), count(*) filter (where p.punch_type = 'out')
    into v_count, v_first_in, v_pairs
    from public.branch_facial_attendance_punch p
    where p.branch_id = p_branch_id and p.employee_id = v_employee.id and p.attendance_date = p_attendance_date;
    if v_count = 0 then
      raise exception 'There is no scan on this day' using errcode = '22023';
    end if;

    -- The first time in belongs to the second part when the first part was already over.
    v_first := case when v_windows.second_start is not null and v_first_in > v_windows.first_end then 3 else 1 end;
    v_last := v_first + v_count - 1;
    if v_last > (case when v_windows.second_start is null then 2 else 4 end) then
      raise exception 'This day has more scans than the shift % needs. Delete the extra scans first.', p_shift using errcode = '22023';
    end if;
    if v_first_in > coalesce(v_windows.second_end, v_windows.first_end) then
      raise exception 'The time in (%) is after this shift ended', to_char(v_first_in, 'FMHH12:MI AM') using errcode = '22023';
    end if;

    -- Renumber in the order that never meets a number still in use.
    declare
      v_from integer;
      v_shift_by integer;
      v_step record;
    begin
      select min(p.punch_number) into v_from from public.branch_facial_attendance_punch p
      where p.branch_id = p_branch_id and p.employee_id = v_employee.id and p.attendance_date = p_attendance_date;
      v_shift_by := v_first - v_from;
      if v_shift_by <> 0 then
        for v_step in
          select p.id, p.punch_number from public.branch_facial_attendance_punch p
          where p.branch_id = p_branch_id and p.employee_id = v_employee.id and p.attendance_date = p_attendance_date
          order by case when v_shift_by > 0 then -p.punch_number else p.punch_number end
        loop
          update public.branch_facial_attendance_punch p
          set punch_number = (v_step.punch_number + v_shift_by)::smallint,
            shift_block = case when v_step.punch_number + v_shift_by <= 2 then 1 else 2 end
          where p.id = v_step.id;
        end loop;
      end if;
    end;

    select coalesce(sum(greatest(0, ceil(extract(epoch from (timezone('Asia/Manila', p.recorded_at)
        - case p.shift_block when 1 then v_windows.first_start else v_windows.second_start end)) / 60)::integer))
        filter (where p.punch_type = 'in'), 0)::integer,
      (array_agg(p.punch_type order by p.punch_number desc))[1]
    into v_late, v_last_type
    from public.branch_facial_attendance_punch p
    where p.branch_id = p_branch_id and p.employee_id = v_employee.id and p.attendance_date = p_attendance_date;

    update public.branch_facial_attendance_scan_state s
    set shift = p_shift,
      next_punch_number = case
        when v_last_type = 'in' then v_last + 1
        when v_last = 2 and v_windows.second_start is not null then 3
        else 5 end,
      completed_pairs = v_pairs,
      late_minutes = v_late,
      is_invalid = false,
      invalidated_at = null,
      updated_at = now()
    where s.branch_id = p_branch_id and s.employee_id = v_employee.id and s.attendance_date = p_attendance_date;

    if v_pairs > 0 then
      v_status := case
        when v_windows.required_scans = 2 or v_pairs >= 2 then case when v_late > 0 then 'present_late' else 'present' end
        else 'half_day' end;
      insert into public.employee_attendance (
        employee_id, attendance_date, shift, status, late_minutes, daily_rate_snapshot, submitted_by, updated_at)
      values (v_employee.id, p_attendance_date, p_shift, v_status, v_late, v_employee.daily_rate, v_state.created_by_branch_admin_id, now())
      on conflict (employee_id, attendance_date) do update
      set shift = excluded.shift, status = excluded.status, late_minutes = excluded.late_minutes, updated_at = now()
      where public.employee_attendance.status in ('not_marked', 'half_day', 'present', 'present_late')
        and public.employee_attendance.submitted_by_tafi_admin_id is null;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'Attendance for this day was already set by an administrator' using errcode = '22023';
      end if;
      insert into public.branch_facial_attendance_log (branch_id, employee_code, attendance_date, recorded_by_branch_admin_id)
      values (p_branch_id, v_employee.employee_code, p_attendance_date, v_state.created_by_branch_admin_id)
      on conflict (branch_id, employee_code, attendance_date) do nothing;
    end if;

    -- A time out missed under the new shift too still makes the day invalid.
    perform public.branch_expire_facial_attendance_scans(p_branch_id, p_attendance_date);
    perform private.audit('day_shift_changed', v_employee.id, v_employee.name, jsonb_build_object(
      'attendance_date', p_attendance_date, 'from', v_state.shift, 'to', p_shift,
      'late_minutes_before', v_state.late_minutes, 'late_minutes_after', v_late));
  end if;

  if p_make_usual and v_employee.assigned_shift is distinct from p_shift then
    update public.employee e set assigned_shift = p_shift, updated_at = now() where e.id = v_employee.id;
    perform private.audit('assigned_shift_changed', v_employee.id, v_employee.name,
      jsonb_build_object('from', coalesce(v_employee.assigned_shift, 'Not set'), 'to', p_shift));
  elsif not v_day then
    raise exception 'Nothing to change: this shift is already used' using errcode = '22023';
  end if;

  return (select jsonb_build_object('late_minutes', s.late_minutes, 'is_invalid', s.is_invalid, 'day_changed', v_day)
    from (select 1) as anchor
    left join public.branch_facial_attendance_scan_state s
      on s.branch_id = p_branch_id and s.employee_id = v_employee.id and s.attendance_date = p_attendance_date);
end;
$$;

revoke all on function public.sa_get_day_shift(uuid, date, text) from public, anon;
revoke all on function public.sa_change_day_shift(uuid, date, text, text, boolean) from public, anon;
grant execute on function public.sa_get_day_shift(uuid, date, text) to authenticated;
grant execute on function public.sa_change_day_shift(uuid, date, text, text, boolean) to authenticated;
