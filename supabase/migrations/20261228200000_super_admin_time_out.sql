-- Super Admin > Attendance scans: time out an employee who cannot scan (for example, sent out to buy
-- something for the store). It records the same time out punch a face scan would, marked
-- source = 'super_admin' with a reason, and completes the attendance the same way as
-- private.facial_mark_attendance. The scan-out hours do not apply: the Super Admin gives the time.
-- It also repairs a day that became invalid because the time out was missed.
-- sa_delete_facial_punch (the trash button) undoes it like any other scan.

alter table public.branch_facial_attendance_punch
  drop constraint if exists branch_facial_attendance_punch_source_check,
  add constraint branch_facial_attendance_punch_source_check check (source in ('tablet', 'phone', 'super_admin')),
  add column if not exists note text;

create function public.sa_time_out_employee(
  p_branch_id uuid, p_attendance_date date, p_employee_code text, p_time time, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now_local timestamp := timezone('Asia/Manila', now());
  v_reason text := left(nullif(btrim(p_reason), ''), 300);
  v_out_local timestamp := p_attendance_date + date_trunc('minute', p_time);
  v_employee public.employee;
  v_state public.branch_facial_attendance_scan_state;
  v_windows record;
  v_in_local timestamp;
  v_admin_id uuid;
  v_block smallint;
  v_pairs smallint;
  v_status text;
  v_rows integer;
begin
  perform private.require_super_admin();
  if p_attendance_date is null or p_time is null then
    raise exception 'Choose the time out' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Write the reason for this time out' using errcode = '22023';
  end if;
  if v_out_local > v_now_local then
    raise exception 'The time out cannot be later than now' using errcode = '22023';
  end if;

  select * into v_employee from public.employee e
  where e.branch_id = p_branch_id and e.employee_code = btrim(p_employee_code) and e.employment_status = 'active';
  if not found then
    raise exception 'Active employee was not found in this branch' using errcode = '22023';
  end if;

  select * into v_state from public.branch_facial_attendance_scan_state s
  where s.branch_id = p_branch_id and s.employee_id = v_employee.id and s.attendance_date = p_attendance_date
  for update;
  if not found or v_state.next_punch_number not in (2, 4) then
    raise exception '% has no open time in on this day', v_employee.name using errcode = '22023';
  end if;
  v_block := case when v_state.next_punch_number = 2 then 1 else 2 end;
  v_admin_id := v_state.created_by_branch_admin_id;

  select timezone('Asia/Manila', p.recorded_at) into v_in_local
  from public.branch_facial_attendance_punch p
  where p.branch_id = p_branch_id and p.employee_id = v_employee.id and p.attendance_date = p_attendance_date
    and p.punch_number = v_state.next_punch_number - 1;
  if v_in_local is null then
    raise exception '% has no open time in on this day', v_employee.name using errcode = '22023';
  end if;
  if v_out_local <= v_in_local then
    raise exception 'The time out must be after the time in (%)', to_char(v_in_local, 'FMHH12:MI AM') using errcode = '22023';
  end if;

  select * into v_windows from public.branch_facial_shift_windows(v_state.shift, p_attendance_date);
  if v_block = 1 and v_windows.second_start is not null and v_out_local > v_windows.second_start then
    raise exception 'The first time out must be before the second part starts (%)', to_char(v_windows.second_start, 'FMHH12:MI AM') using errcode = '22023';
  end if;

  insert into public.branch_facial_attendance_punch (
    branch_id, employee_id, attendance_date, punch_number, shift_block, punch_type,
    recorded_by_branch_admin_id, recorded_at, source, recorded_by_auth_user_id, note)
  values (p_branch_id, v_employee.id, p_attendance_date, v_state.next_punch_number, v_block, 'out',
    v_admin_id, v_out_local at time zone 'Asia/Manila', 'super_admin', auth.uid(), v_reason);

  v_pairs := v_state.completed_pairs + 1;
  update public.branch_facial_attendance_scan_state s
  set next_punch_number = case when v_block = 1 and v_windows.second_start is not null then 3 else 5 end,
    scans_completed = s.scans_completed + 1,
    completed_pairs = v_pairs,
    is_invalid = false,
    invalidated_at = null,
    updated_by_branch_admin_id = v_admin_id,
    updated_at = now()
  where s.branch_id = p_branch_id and s.employee_id = v_employee.id and s.attendance_date = p_attendance_date;

  v_status := case
    when v_windows.required_scans = 2 or v_pairs >= 2 then case when v_state.late_minutes > 0 then 'present_late' else 'present' end
    else 'half_day' end;

  -- A locked day is refused here by the table's own period lock (TAFI Admin unlocks it).
  insert into public.employee_attendance (
    employee_id, attendance_date, shift, status, late_minutes, daily_rate_snapshot, submitted_by, updated_at)
  values (v_employee.id, p_attendance_date, v_state.shift, v_status, v_state.late_minutes, v_employee.daily_rate, v_admin_id, now())
  on conflict (employee_id, attendance_date) do update
  set shift = excluded.shift, status = excluded.status, late_minutes = excluded.late_minutes,
    daily_rate_snapshot = excluded.daily_rate_snapshot, submitted_by = excluded.submitted_by, updated_at = now()
  where public.employee_attendance.status = 'not_marked'
    or (public.employee_attendance.status = 'half_day' and v_status in ('present', 'present_late'));
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'Attendance for this day was already set by an administrator' using errcode = '22023';
  end if;

  insert into public.branch_facial_attendance_log (branch_id, employee_code, attendance_date, recorded_by_branch_admin_id)
  values (p_branch_id, v_employee.employee_code, p_attendance_date, v_admin_id)
  on conflict (branch_id, employee_code, attendance_date) do update
  set recorded_by_branch_admin_id = excluded.recorded_by_branch_admin_id, recorded_at = now();

  perform private.audit('employee_timed_out', v_employee.id, v_employee.name, jsonb_build_object(
    'branch_id', p_branch_id, 'attendance_date', p_attendance_date, 'time_out', to_char(v_out_local, 'HH24:MI'),
    'reason', v_reason, 'status', v_status));
  return v_status;
end;
$$;
revoke all on function public.sa_time_out_employee(uuid, date, text, time, text) from public, anon;
grant execute on function public.sa_time_out_employee(uuid, date, text, time, text) to authenticated;

-- The list also gives the reason and when that part of the shift ends (the suggested time out).
drop function public.sa_list_attendance_scans(date, uuid);
create function public.sa_list_attendance_scans(p_date date, p_branch_id uuid default null)
returns table (punch_id bigint, branch_id uuid, branch_name text, employee_code text, employee_name text,
  employee_position text, punch_number smallint, shift_block smallint, punch_type text, recorded_at timestamptz,
  photo text, similarity numeric, source text, note text, part_ends time)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select p.id, p.branch_id, b.name, e.employee_code, e.name, e.position, p.punch_number, p.shift_block, p.punch_type,
    p.recorded_at,
    case when ph.image_data is null then null
      else 'data:' || ph.content_type || ';base64,' || translate(encode(ph.image_data, 'base64'), E'\n', '') end,
    ph.similarity, p.source, p.note,
    case when p.shift_block = 1 then shift.first_end else shift.second_end end
  from public.branch_facial_attendance_punch p
  join public.employee e on e.id = p.employee_id
  join public.branch b on b.id = p.branch_id
  left join public.branch_facial_punch_photo ph on ph.punch_id = p.id
  left join public.branch_facial_attendance_scan_state state
    on state.branch_id = p.branch_id and state.employee_id = p.employee_id and state.attendance_date = p.attendance_date
  left join public.attendance_shift shift on shift.code = state.shift
  where p.attendance_date = p_date
    and (p_branch_id is null or p.branch_id = p_branch_id)
  order by b.name, e.name, p.punch_number;
end;
$$;
revoke all on function public.sa_list_attendance_scans(date, uuid) from public, anon;
grant execute on function public.sa_list_attendance_scans(date, uuid) to authenticated;
