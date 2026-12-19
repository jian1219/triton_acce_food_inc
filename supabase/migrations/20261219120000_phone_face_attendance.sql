-- Face attendance from the phone apps (Employee, Branch Admin, Store Manager), for days when the
-- branch's attendance tablet is not in use. The Super Admin turns it on per branch and sets the
-- hours it works (Manila time). The phone reads the face on the device, the database checks it
-- against that person's own enrolled faces, and the punch follows the same shift and late rules as
-- the tablet (shared private.facial_mark_attendance). Phone punches are marked source = 'phone' and
-- keep a photo, shown in Super Admin > Attendance scans.

-- Schedule, one row per branch (no row = off).
create table if not exists public.phone_face_attendance_setting (
  branch_id uuid primary key references public.branch (id) on delete cascade,
  enabled boolean not null default false,
  start_time time not null default '08:00',
  end_time time not null default '22:00',
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint phone_face_attendance_hours check (start_time < end_time)
);
alter table public.phone_face_attendance_setting enable row level security;
revoke all on public.phone_face_attendance_setting from public, anon, authenticated;

alter table public.branch_facial_attendance_punch
  add column if not exists source text not null default 'tablet',
  add column if not exists recorded_by_auth_user_id uuid;
alter table public.branch_facial_attendance_punch drop constraint if exists branch_facial_attendance_punch_source_check;
alter table public.branch_facial_attendance_punch
  add constraint branch_facial_attendance_punch_source_check check (source in ('tablet', 'phone'));

-- The scan rules, shared by the tablet and the phone apps (moved out of
-- branch_admin_mark_facial_attendance unchanged, minus the session check).
create or replace function private.facial_mark_attendance(p_branch_id uuid, p_admin_id uuid, p_attendance_date date, p_employee_code text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
begin
  v_admin_id := p_admin_id;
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
      public.branch_facial_attendance_shift_for_time(v_now_local)
    );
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
$function$;

revoke all on function private.facial_mark_attendance(uuid, uuid, date, text) from public, anon, authenticated;

-- Tablet: same as before, now through the shared rules.
create or replace function public.branch_admin_mark_facial_attendance(p_session_token uuid, p_attendance_date date, p_employee_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid;
  v_branch_id uuid;
begin
  select branch_admin.id, branch_admin.branch_id
  into v_admin_id, v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
  return private.facial_mark_attendance(v_branch_id, v_admin_id, p_attendance_date, p_employee_code);
end;
$$;

-- Super Admin: every branch with its phone face attendance hours.
create or replace function public.sa_list_phone_face_attendance()
returns table (branch_id uuid, branch_name text, enabled boolean, start_time time, end_time time, updated_at timestamptz, phone_scans_today integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select b.id, b.name::text, coalesce(s.enabled, false), coalesce(s.start_time, time '08:00'), coalesce(s.end_time, time '22:00'), s.updated_at,
    (select count(*)::integer from public.branch_facial_attendance_punch p
     where p.branch_id = b.id and p.source = 'phone' and p.attendance_date = timezone('Asia/Manila', now())::date)
  from public.branch b
  left join public.phone_face_attendance_setting s on s.branch_id = b.id
  order by b.name;
end;
$$;

create or replace function public.sa_save_phone_face_attendance(p_branch_id uuid, p_enabled boolean, p_start_time time, p_end_time time)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch text;
begin
  perform private.require_super_admin();
  select b.name::text into v_branch from public.branch b where b.id = p_branch_id;
  if v_branch is null then
    raise exception 'Branch not found' using errcode = '22023';
  end if;
  if p_start_time is null or p_end_time is null or p_start_time >= p_end_time then
    raise exception 'The start time must be before the end time' using errcode = '22023';
  end if;
  insert into public.phone_face_attendance_setting (branch_id, enabled, start_time, end_time, updated_by, updated_at)
  values (p_branch_id, coalesce(p_enabled, false), p_start_time, p_end_time, auth.uid(), now())
  on conflict (branch_id) do update
  set enabled = excluded.enabled, start_time = excluded.start_time, end_time = excluded.end_time,
    updated_by = excluded.updated_by, updated_at = now();
  perform private.audit('phone_face_attendance_set', p_branch_id, v_branch,
    jsonb_build_object('enabled', coalesce(p_enabled, false), 'start', p_start_time, 'end', p_end_time));
end;
$$;

-- The signed-in person's employee record, for the phone functions.
create or replace function private.phone_attendance_employee()
returns public.employee
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.current_app_user(
    array['employee', 'branch_admin', 'store_manager']::public.app_role[]);
  v_employee public.employee;
begin
  select * into v_employee from public.employee e
  where e.id = v_user.employee_id and e.employment_status = 'active';
  if not found then
    raise exception 'Your account is not linked to an active employee record. Ask the Super Admin.' using errcode = '42501';
  end if;
  return v_employee;
end;
$$;
revoke all on function private.phone_attendance_employee() from public, anon, authenticated;

-- Phone: is face attendance open now, and how far today's scans are.
create or replace function public.phone_face_attendance_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.phone_attendance_employee();
  v_setting public.phone_face_attendance_setting;
  v_today date := timezone('Asia/Manila', now())::date;
  v_now time := timezone('Asia/Manila', now())::time;
  v_state public.branch_facial_attendance_scan_state;
  v_day_status text;
begin
  select a.status into v_day_status from public.employee_attendance a
  where a.employee_id = v_employee.id and a.attendance_date = v_today;
  select * into v_setting from public.phone_face_attendance_setting s where s.branch_id = v_employee.branch_id;
  select * into v_state from public.branch_facial_attendance_scan_state st
  where st.branch_id = v_employee.branch_id and st.employee_id = v_employee.id and st.attendance_date = v_today;
  return jsonb_build_object(
    'enabled', coalesce(v_setting.enabled, false),
    'open_now', coalesce(v_setting.enabled, false) and v_now between v_setting.start_time and v_setting.end_time,
    'start_time', v_setting.start_time,
    'end_time', v_setting.end_time,
    'branch_name', (select b.name from public.branch b where b.id = v_employee.branch_id),
    'employee_code', v_employee.employee_code,
    'day_status', v_day_status,
    'enrolled', exists (select 1 from public.branch_employee_face_template t
      where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id),
    'next', case
      when v_state.is_invalid then 'INVALID'
      when v_state.next_punch_number is null and coalesce(v_day_status, 'not_marked') <> 'not_marked' then 'COMPLETE'
      when v_state.next_punch_number is null then 'IN_SHIFT_1'
      when v_state.next_punch_number = 1 then 'IN_SHIFT_1'
      when v_state.next_punch_number = 2 then 'OUT_SHIFT_1'
      when v_state.next_punch_number = 3 then 'IN_SHIFT_2'
      when v_state.next_punch_number = 4 then 'OUT_SHIFT_2'
      else 'COMPLETE' end,
    'punches', coalesce((
      select jsonb_agg(jsonb_build_object('punch_number', p.punch_number, 'punch_type', p.punch_type,
        'shift_block', p.shift_block, 'recorded_at', p.recorded_at, 'source', p.source) order by p.punch_number)
      from public.branch_facial_attendance_punch p
      where p.branch_id = v_employee.branch_id and p.employee_id = v_employee.id and p.attendance_date = v_today), '[]'::jsonb)
  );
end;
$$;

-- Phone: time in / out with the face. p_embedding is the face read on the phone (128 numbers),
-- p_photo a small JPEG taken at the same moment.
create or replace function public.phone_face_attendance_punch(p_embedding jsonb, p_photo_base64 text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.phone_attendance_employee();
  v_setting public.phone_face_attendance_setting;
  v_today date := timezone('Asia/Manila', now())::date;
  v_now time := timezone('Asia/Manila', now())::time;
  v_own double precision;
  v_other double precision;
  v_image bytea;
  v_admin_id uuid;
  v_mode text;
  v_result text;
  v_punch_id bigint;
begin
  select * into v_setting from public.phone_face_attendance_setting s where s.branch_id = v_employee.branch_id;
  if not coalesce(v_setting.enabled, false) then
    raise exception 'Phone face attendance is turned off for your branch. Use the attendance tablet.' using errcode = '42501';
  end if;
  if v_now < v_setting.start_time or v_now > v_setting.end_time then
    raise exception 'Phone face attendance works from % to % only.',
      to_char(v_setting.start_time, 'FMHH12:MI AM'), to_char(v_setting.end_time, 'FMHH12:MI AM') using errcode = '42501';
  end if;

  if jsonb_typeof(p_embedding) is distinct from 'array' or jsonb_array_length(p_embedding) <> 128
     or exists (select 1 from jsonb_array_elements(p_embedding) as el(v) where jsonb_typeof(el.v) <> 'number') then
    raise exception 'A valid face reading is required' using errcode = '22023';
  end if;

  begin
    v_image := decode(regexp_replace(coalesce(p_photo_base64, ''), '^data:image/[a-z]+;base64,', ''), 'base64');
  exception when others then
    raise exception 'The photo is not a valid image' using errcode = '22023';
  end;
  if length(v_image) < 500 or length(v_image) > 200000 or substring(v_image from 1 for 3) <> '\xffd8ff'::bytea then
    raise exception 'The photo must be a JPEG between 0.5 KB and 200 KB' using errcode = '22023';
  end if;

  -- The face must be this person's (enrolled looks and the learned look), and clearly closer to
  -- them than to anyone else in the branch.
  if not exists (select 1 from public.branch_employee_face_template t
    where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id) then
    raise exception 'Your face is not enrolled yet. Ask your manager to enroll it on the attendance tablet.' using errcode = '22023';
  end if;
  select max(private.face_cosine(p_embedding, f.embedding)) into v_own
  from (
    select t.embedding from public.branch_employee_face_template t
    where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id
    union all
    select l.embedding from public.branch_employee_face_learned l
    where l.employee_id = v_employee.id and l.branch_id = v_employee.branch_id
  ) f
  where jsonb_array_length(f.embedding) = 128;
  select max(private.face_cosine(p_embedding, t.embedding)) into v_other
  from public.branch_employee_face_template t
  join public.employee e on e.id = t.employee_id and e.employment_status = 'active'
  where t.branch_id = v_employee.branch_id and t.employee_id <> v_employee.id
    and jsonb_array_length(t.embedding) = 128;
  if v_own is null or v_own < 0.45 or (v_other is not null and v_own - v_other < 0.05) then
    raise exception 'Your face did not match. Face the camera in good light, remove the mask or cap, and try again.' using errcode = '22023';
  end if;

  -- Punches are recorded under the branch's attendance login, like the tablet's.
  select ba.id into v_admin_id from public.branch_admin ba
  where ba.branch_id = v_employee.branch_id order by ba.created_at limit 1;
  if v_admin_id is null then
    raise exception 'Your branch has no attendance login yet. Ask the Super Admin.' using errcode = '22023';
  end if;

  -- Today must be in facial mode; set it when nobody chose a mode yet (as the tablet does).
  select m.mode into v_mode from public.branch_attendance_input_mode m
  where m.branch_id = v_employee.branch_id and m.attendance_date = v_today;
  if v_mode is null then
    insert into public.branch_attendance_input_mode (branch_id, attendance_date, mode, updated_by_branch_admin_id, updated_at)
    values (v_employee.branch_id, v_today, 'facial', v_admin_id, now())
    on conflict (branch_id, attendance_date) do nothing;
  elsif v_mode <> 'facial' then
    raise exception 'Today''s attendance is being entered by hand at your branch. Ask your Branch Admin.' using errcode = '22023';
  end if;

  v_result := private.facial_mark_attendance(v_employee.branch_id, v_admin_id, v_today, v_employee.employee_code);

  if v_result not in ('already_recorded', 'invalid') then
    select p.id into v_punch_id from public.branch_facial_attendance_punch p
    where p.branch_id = v_employee.branch_id and p.employee_id = v_employee.id and p.attendance_date = v_today
    order by p.punch_number desc limit 1;
    update public.branch_facial_attendance_punch
    set source = 'phone', recorded_by_auth_user_id = auth.uid()
    where id = v_punch_id;
    insert into public.branch_facial_punch_photo (punch_id, branch_id, employee_id, image_data, similarity)
    values (v_punch_id, v_employee.branch_id, v_employee.id, v_image, round(v_own::numeric, 4))
    on conflict do nothing;
    perform private.audit('phone_face_attendance', v_employee.id, v_employee.name::text,
      jsonb_build_object('result', v_result, 'similarity', round(v_own::numeric, 3)));
  end if;

  return jsonb_build_object('result', v_result, 'similarity', round(v_own::numeric, 4), 'recorded_at', now());
end;
$$;

-- Super Admin > Attendance scans: show which scans came from a phone.
drop function if exists public.sa_list_attendance_scans(date, uuid);
create function public.sa_list_attendance_scans(p_date date, p_branch_id uuid default null)
returns table (punch_id bigint, branch_id uuid, branch_name text, employee_code text, employee_name text, employee_position text,
  punch_number smallint, shift_block smallint, punch_type text, recorded_at timestamptz, photo text, similarity numeric, source text)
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
    ph.similarity, p.source
  from public.branch_facial_attendance_punch p
  join public.employee e on e.id = p.employee_id
  join public.branch b on b.id = p.branch_id
  left join public.branch_facial_punch_photo ph on ph.punch_id = p.id
  where p.attendance_date = p_date
    and (p_branch_id is null or p.branch_id = p_branch_id)
  order by b.name, e.name, p.punch_number;
end;
$$;

revoke all on function public.sa_list_phone_face_attendance() from public, anon;
revoke all on function public.sa_save_phone_face_attendance(uuid, boolean, time, time) from public, anon;
revoke all on function public.phone_face_attendance_status() from public, anon;
revoke all on function public.phone_face_attendance_punch(jsonb, text) from public, anon;
revoke all on function public.sa_list_attendance_scans(date, uuid) from public, anon;
grant execute on function public.sa_list_phone_face_attendance() to authenticated;
grant execute on function public.sa_save_phone_face_attendance(uuid, boolean, time, time) to authenticated;
grant execute on function public.phone_face_attendance_status() to authenticated;
grant execute on function public.phone_face_attendance_punch(jsonb, text) to authenticated;
grant execute on function public.sa_list_attendance_scans(date, uuid) to authenticated;
