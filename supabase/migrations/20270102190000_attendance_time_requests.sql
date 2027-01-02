-- Time requests: when an employee could not scan (forgot, tablet low battery, phone problem), the Branch Admin types the
-- time the employee was really in the store, with a reason. The TAFI Admin accepts or rejects it. Accepting puts the
-- times in the face attendance and works out the late minutes and the attendance again; rejecting changes nothing.
-- One request holds the times of one employee on one day (in_1, out_1, in_2, out_2; empty = not changed).

alter table public.branch_facial_attendance_punch drop constraint branch_facial_attendance_punch_source_check;
alter table public.branch_facial_attendance_punch
  add constraint branch_facial_attendance_punch_source_check check (source in ('tablet', 'phone', 'super_admin', 'time_request'));

create table public.attendance_time_request (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch (id) on delete cascade,
  employee_id uuid not null references public.employee (id) on delete cascade,
  attendance_date date not null,
  shift text not null references public.attendance_shift (code),
  in_1 time,
  out_1 time,
  in_2 time,
  out_2 time,
  reason text not null check (length(reason) between 1 and 300),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled')),
  scans_before timestamptz[] not null, -- the four scans before the change, null = no scan
  late_before integer not null default 0,
  late_after integer,
  status_after text,
  requested_by uuid,
  requested_name text not null,
  requested_by_branch_admin_id uuid not null references public.branch_admin (id) on delete cascade,
  created_at timestamptz not null default now(),
  decided_by uuid,
  decided_name text,
  decided_at timestamptz,
  decision_note text check (length(decision_note) <= 300),
  check (coalesce(in_1, out_1, in_2, out_2) is not null)
);
create unique index attendance_time_request_one_pending on public.attendance_time_request (employee_id, attendance_date) where status = 'pending';
create index attendance_time_request_branch_idx on public.attendance_time_request (branch_id, created_at desc);
create index attendance_time_request_status_idx on public.attendance_time_request (status, created_at desc);
alter table public.attendance_time_request enable row level security;
revoke all on public.attendance_time_request from public, anon, authenticated;
create trigger attendance_time_request_live_update after insert or update or delete on public.attendance_time_request
for each statement execute function private.broadcast_table_change();

-- The signed-in Branch Admin.
create function private.time_request_branch_admin(p_session_token uuid)
returns public.branch_admin
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin public.branch_admin;
begin
  select a.* into v_admin
  from public.branch_admin_session s join public.branch_admin a on a.id = s.branch_admin_id
  where s.session_token = p_session_token and s.expires_at > now();
  if v_admin.id is null then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
  return v_admin;
end;
$$;

-- A day's four scans, null = no scan.
create function private.attendance_day_scans(p_branch_id uuid, p_employee_id uuid, p_date date)
returns timestamptz[]
language sql stable security definer set search_path = '' as $$
  select array_agg(p.recorded_at order by n)
  from generate_series(1, 4) n
  left join public.branch_facial_attendance_punch p
    on p.branch_id = p_branch_id and p.employee_id = p_employee_id and p.attendance_date = p_date and p.punch_number = n;
$$;

-- What the day becomes with these times. Nothing is saved. Same rules as the scans (private.facial_mark_attendance
-- and public.branch_expire_facial_attendance_scans). p_new: also refuse what should be fixed before asking.
create function private.attendance_time_plan(p_branch_id uuid, p_employee_id uuid, p_date date, p_shift text, p_times time[], p_new boolean)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_now timestamp := timezone('Asia/Manila', now());
  v_labels constant text[] := array['time in', 'time out', 'second time in', 'second time out'];
  v_state public.branch_facial_attendance_scan_state;
  v_shift text;
  v_windows record;
  v_rules record;
  v_scans timestamptz[] := private.attendance_day_scans(p_branch_id, p_employee_id, p_date);
  v_times timestamp[] := array[null, null, null, null]::timestamp[];
  v_last integer := 0;
  v_pairs integer := 0;
  v_late integer := 0;
  v_closes timestamp;
  v_invalid boolean := false;
  v_day_status text;
  n integer;
begin
  select * into v_state from public.branch_facial_attendance_scan_state s
  where s.branch_id = p_branch_id and s.employee_id = p_employee_id and s.attendance_date = p_date;
  v_shift := coalesce(v_state.shift, p_shift);
  select * into v_windows from public.branch_facial_shift_windows(v_shift, p_date);
  if v_windows.first_start is null then
    raise exception 'Choose the shift of this day' using errcode = '22023';
  end if;
  select * into v_rules from private.attendance_scan_rules();

  select a.status into v_day_status from public.employee_attendance a
  where a.employee_id = p_employee_id and a.attendance_date = p_date;
  if v_day_status not in ('not_marked', 'absent', 'half_day', 'present', 'present_late') then
    raise exception 'This day is set as %. Change that first in Attendance.', initcap(replace(v_day_status, '_', ' ')) using errcode = '22023';
  end if;
  if exists (
    select 1 from public.branch_employee_leave_request l
    join public.employee e on e.id = p_employee_id and e.employee_code = l.employee_code
    where l.branch_id = p_branch_id and l.status = 'approved' and p_date between l.start_date and l.end_date) then
    raise exception 'This employee has approved leave on this day' using errcode = '22023';
  end if;

  for n in 1..4 loop
    v_times[n] := coalesce(p_date + p_times[n], timezone('Asia/Manila', v_scans[n]));
    if p_times[n] is not null then
      if n > 2 and v_windows.second_start is null then
        raise exception 'The shift % has only one time in and time out', v_shift using errcode = '22023';
      end if;
      if v_times[n] > v_now then
        raise exception 'The % (%) cannot be later than now', v_labels[n], to_char(v_times[n], 'FMHH12:MI AM') using errcode = '22023';
      end if;
      if p_new and date_trunc('minute', timezone('Asia/Manila', v_scans[n])) = v_times[n] then
        raise exception 'The % is already %', v_labels[n], to_char(v_times[n], 'FMHH12:MI AM') using errcode = '22023';
      end if;
    end if;
    if v_times[n] is null then continue; end if;
    if n in (2, 4) and v_times[n - 1] is null then
      raise exception 'Type the % too', v_labels[n - 1] using errcode = '22023';
    end if;
    if n = 3 and v_times[1] is not null and v_times[2] is null then
      raise exception 'Type the time out of the first part too' using errcode = '22023';
    end if;
    if v_last > 0 and v_times[n] <= v_times[v_last] then
      raise exception 'The % (%) must be after the % (%)', v_labels[n], to_char(v_times[n], 'FMHH12:MI AM'),
        v_labels[v_last], to_char(v_times[v_last], 'FMHH12:MI AM') using errcode = '22023';
    end if;
    if p_times[n] is not null and n in (1, 3) and v_times[n] > (case n when 1 then v_windows.first_end else v_windows.second_end end) then
      raise exception 'The % (%) is after this part of the shift ended (%)', v_labels[n], to_char(v_times[n], 'FMHH12:MI AM'),
        to_char(case n when 1 then v_windows.first_end else v_windows.second_end end, 'FMHH12:MI AM') using errcode = '22023';
    end if;
    if p_times[n] is not null and n = 2 and v_times[n] > v_windows.second_start then
      raise exception 'The first time out must be before the second part starts (%)', to_char(v_windows.second_start, 'FMHH12:MI AM') using errcode = '22023';
    end if;
    v_last := n;
    if n in (1, 3) then
      v_late := v_late + greatest(0, ceil(extract(epoch from (v_times[n]
        - case n when 1 then v_windows.first_start else v_windows.second_start end)) / 60)::integer);
    else
      v_pairs := v_pairs + 1;
    end if;
  end loop;

  -- A time in without a time out, when it is too late to scan it.
  if v_last in (1, 3) then
    v_closes := case
      when v_last = 1 and not public.attendance_shift_is_single(v_shift)
        then v_windows.first_end + make_interval(mins => v_rules.break_out_closes_minutes)
      else p_date + v_rules.last_out_until end;
    v_invalid := v_now > v_closes;
    if v_invalid and p_new then
      raise exception 'Type the % too. Without it the day is not counted.', v_labels[v_last + 1] using errcode = '22023';
    end if;
  end if;

  return jsonb_build_object(
    'shift', v_shift,
    'scans_before', to_jsonb(v_scans),
    'late_before', coalesce(v_state.late_minutes, 0),
    'late_after', v_late,
    'pairs', v_pairs,
    'scans', (select count(*) from unnest(v_times) t where t is not null),
    'next', case when v_last in (1, 3) then v_last + 1 when v_last = 2 and v_windows.second_start is not null then 3 else 5 end,
    'is_invalid', v_invalid,
    'status', case
      when v_invalid or v_pairs = 0 then 'not_marked'
      when v_windows.second_start is not null and v_pairs < 2 then 'half_day'
      when v_late > 0 then 'present_late' else 'present' end);
end;
$$;

create function private.attendance_time_push(p_users uuid[], p_title text, p_body text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.push_send(p_users, p_title, p_body, 'attendance-time');
exception when others then
  raise warning 'Time request notification was not sent: %', sqlerrm;
end;
$$;

-- One request for the screens. Waiting requests show the scans as they are now and what accepting would do.
create function private.attendance_time_request_json(r public.attendance_time_request)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan jsonb;
  v_problem text;
begin
  if r.status = 'pending' then
    begin
      v_plan := private.attendance_time_plan(r.branch_id, r.employee_id, r.attendance_date, r.shift, array[r.in_1, r.out_1, r.in_2, r.out_2], false);
    exception when others then
      v_problem := sqlerrm;
    end;
  end if;
  return (select jsonb_build_object(
      'request_id', r.id, 'branch_id', r.branch_id, 'branch_name', b.name,
      'employee_code', e.employee_code, 'employee_name', e.name,
      'attendance_date', r.attendance_date, 'shift', coalesce(v_plan->>'shift', r.shift),
      'times', jsonb_build_array(r.in_1, r.out_1, r.in_2, r.out_2),
      'scans_before', coalesce(v_plan->'scans_before', to_jsonb(r.scans_before)),
      'late_before', coalesce((v_plan->>'late_before')::integer, r.late_before),
      'late_after', coalesce((v_plan->>'late_after')::integer, r.late_after),
      'status_after', coalesce(v_plan->>'status', r.status_after),
      'is_invalid_after', coalesce((v_plan->>'is_invalid')::boolean, false),
      'problem', v_problem,
      'reason', r.reason, 'status', r.status, 'requested_name', r.requested_name, 'created_at', r.created_at,
      'decided_name', r.decided_name, 'decided_at', r.decided_at, 'decision_note', r.decision_note)
    from public.branch b, public.employee e where b.id = r.branch_id and e.id = r.employee_id);
end;
$$;

-- Branch Admin: an employee's day, for the request form.
create function public.branch_admin_get_attendance_day(p_session_token uuid, p_employee_code text, p_date date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin public.branch_admin := private.time_request_branch_admin(p_session_token);
  v_employee public.employee;
  v_state public.branch_facial_attendance_scan_state;
begin
  select * into v_employee from public.employee e
  where e.branch_id = v_admin.branch_id and e.employee_code = btrim(p_employee_code);
  if not found then
    raise exception 'Employee was not found in this branch' using errcode = '22023';
  end if;
  select * into v_state from public.branch_facial_attendance_scan_state s
  where s.branch_id = v_admin.branch_id and s.employee_id = v_employee.id and s.attendance_date = p_date;
  return jsonb_build_object(
    'shift', coalesce(v_state.shift, v_employee.assigned_shift),
    'scans', to_jsonb(private.attendance_day_scans(v_admin.branch_id, v_employee.id, p_date)),
    'late_minutes', coalesce(v_state.late_minutes, 0),
    'waiting', exists (select 1 from public.attendance_time_request r
      where r.employee_id = v_employee.id and r.attendance_date = p_date and r.status = 'pending'));
end;
$$;

create function public.branch_admin_request_attendance_time(
  p_session_token uuid, p_employee_code text, p_date date, p_reason text, p_shift text default null,
  p_in_1 time default null, p_out_1 time default null, p_in_2 time default null, p_out_2 time default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.branch_admin := private.time_request_branch_admin(p_session_token);
  v_today date := timezone('Asia/Manila', now())::date;
  v_reason text := left(nullif(btrim(p_reason), ''), 300);
  v_times time[] := array[date_trunc('minute', p_in_1)::time, date_trunc('minute', p_out_1)::time,
    date_trunc('minute', p_in_2)::time, date_trunc('minute', p_out_2)::time];
  v_employee public.employee;
  v_shift text;
  v_plan jsonb;
  v_id uuid;
  v_name text;
begin
  if p_date is null or p_date > v_today or p_date < v_today - 30 then
    raise exception 'Choose today or a day in the last 30 days' using errcode = '22023';
  end if;
  if coalesce(p_in_1, p_out_1, p_in_2, p_out_2) is null then
    raise exception 'Type the time the employee was in the store' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Write the reason' using errcode = '22023';
  end if;
  select * into v_employee from public.employee e
  where e.branch_id = v_admin.branch_id and e.employee_code = btrim(p_employee_code) and e.employment_status = 'active';
  if not found then
    raise exception 'Active employee was not found in this branch' using errcode = '22023';
  end if;
  -- The employee's own shift. Only an employee without one needs a shift chosen here.
  v_shift := coalesce(v_employee.assigned_shift, p_shift);
  if v_employee.assigned_shift is null and p_shift is not null
    and not exists (select 1 from public.branch_attendance_shift bs where bs.branch_id = v_admin.branch_id and bs.shift_code = p_shift) then
    raise exception 'Choose one of this branch''s shifts' using errcode = '22023';
  end if;
  v_plan := private.attendance_time_plan(v_admin.branch_id, v_employee.id, p_date, v_shift, v_times, true);

  select u.full_name into v_name from public.app_user u where u.auth_user_id = auth.uid();
  insert into public.attendance_time_request (branch_id, employee_id, attendance_date, shift, in_1, out_1, in_2, out_2, reason,
    scans_before, late_before, late_after, status_after, requested_by, requested_name, requested_by_branch_admin_id)
  values (v_admin.branch_id, v_employee.id, p_date, v_plan->>'shift', v_times[1], v_times[2], v_times[3], v_times[4], v_reason,
    private.attendance_day_scans(v_admin.branch_id, v_employee.id, p_date), (v_plan->>'late_before')::integer,
    (v_plan->>'late_after')::integer, v_plan->>'status', auth.uid(), coalesce(v_name, v_admin.name, 'Branch Admin'), v_admin.id)
  on conflict (employee_id, attendance_date) where status = 'pending' do nothing
  returning id into v_id;
  if v_id is null then
    raise exception 'A time request for this employee and day is already waiting for the TAFI Admin' using errcode = '23505';
  end if;
  perform private.attendance_time_push(private.push_users('tafi_admin', null), 'Time request to check',
    format('%s: %s, %s. %s', (select b.name from public.branch b where b.id = v_admin.branch_id), v_employee.name, to_char(p_date, 'Mon FMDD'), v_reason));
  return v_id;
end;
$$;

create function public.branch_admin_cancel_attendance_time(p_session_token uuid, p_request_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.branch_admin := private.time_request_branch_admin(p_session_token);
begin
  update public.attendance_time_request r set status = 'cancelled', decided_at = now(), decided_by = auth.uid()
  where r.id = p_request_id and r.branch_id = v_admin.branch_id and r.status = 'pending';
  if not found then
    raise exception 'This request was already answered. Refresh and try again.' using errcode = '22023';
  end if;
  return true;
end;
$$;

-- Waiting requests first, then the answered ones of the last 30 days.
create function public.branch_admin_list_attendance_time(p_session_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin public.branch_admin := private.time_request_branch_admin(p_session_token);
begin
  return coalesce((select jsonb_agg(private.attendance_time_request_json(r) order by (r.status = 'pending') desc, r.created_at desc)
    from public.attendance_time_request r
    where r.branch_id = v_admin.branch_id and r.status <> 'cancelled' and (r.status = 'pending' or r.created_at > now() - interval '30 days')), '[]'::jsonb);
end;
$$;

create function public.tafi_admin_list_attendance_time(p_session_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  return coalesce((select jsonb_agg(private.attendance_time_request_json(r)
      order by (r.status = 'pending') desc, case when r.status = 'pending' then r.created_at end, r.decided_at desc)
    from public.attendance_time_request r
    where r.status = 'pending' or (r.status <> 'cancelled' and r.decided_at > now() - interval '30 days')), '[]'::jsonb);
end;
$$;

create function public.tafi_admin_decide_attendance_time(p_session_token uuid, p_request_id uuid, p_accept boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tafi uuid := private.tafi_admin_id_for(p_session_token);
  v_note text := left(nullif(btrim(p_note), ''), 300);
  r public.attendance_time_request;
  v_employee public.employee;
  v_times time[];
  v_plan jsonb;
  v_locked boolean;
  v_invalid boolean;
  v_rows integer;
  n integer;
begin
  if p_accept is null then
    raise exception 'Choose accept or reject' using errcode = '22023';
  end if;
  select * into r from public.attendance_time_request t where t.id = p_request_id for update;
  if r.id is null or r.status <> 'pending' then
    raise exception 'This request was already answered. Refresh and try again.' using errcode = '22023';
  end if;
  select * into v_employee from public.employee e where e.id = r.employee_id;

  if p_accept then
    if v_employee.branch_id is distinct from r.branch_id then
      raise exception 'This employee is now in another branch' using errcode = '22023';
    end if;
    v_times := array[r.in_1, r.out_1, r.in_2, r.out_2];
    -- Wait for a scan that is being saved, then work it out with the scans as they are now.
    perform 1 from public.branch_facial_attendance_scan_state s
    where s.branch_id = r.branch_id and s.employee_id = r.employee_id and s.attendance_date = r.attendance_date for update;
    v_plan := private.attendance_time_plan(r.branch_id, r.employee_id, r.attendance_date, r.shift, v_times, false);
    v_invalid := (v_plan->>'is_invalid')::boolean;
    r.scans_before := private.attendance_day_scans(r.branch_id, r.employee_id, r.attendance_date);

    for n in 1..4 loop
      if v_times[n] is not null then
        insert into public.branch_facial_attendance_punch as p (branch_id, employee_id, attendance_date, punch_number, shift_block,
          punch_type, recorded_by_branch_admin_id, recorded_at, source, recorded_by_auth_user_id, note)
        values (r.branch_id, r.employee_id, r.attendance_date, n, case when n <= 2 then 1 else 2 end, case when n in (1, 3) then 'in' else 'out' end,
          r.requested_by_branch_admin_id, (r.attendance_date + v_times[n]) at time zone 'Asia/Manila', 'time_request', auth.uid(), r.reason)
        on conflict (branch_id, employee_id, attendance_date, punch_number) do update
        set recorded_at = excluded.recorded_at, source = excluded.source, note = excluded.note,
          recorded_by_auth_user_id = excluded.recorded_by_auth_user_id;
      end if;
    end loop;

    insert into public.branch_facial_attendance_scan_state as s (branch_id, employee_id, employee_code, attendance_date, shift,
      next_punch_number, scans_completed, completed_pairs, late_minutes, is_invalid, invalidated_at,
      created_by_branch_admin_id, updated_by_branch_admin_id)
    values (r.branch_id, r.employee_id, v_employee.employee_code, r.attendance_date, v_plan->>'shift',
      (v_plan->>'next')::smallint, (v_plan->>'scans')::smallint, (v_plan->>'pairs')::smallint, (v_plan->>'late_after')::integer,
      v_invalid, case when v_invalid then now() end, r.requested_by_branch_admin_id, r.requested_by_branch_admin_id)
    on conflict (branch_id, employee_id, attendance_date) do update
    set next_punch_number = excluded.next_punch_number, scans_completed = excluded.scans_completed,
      completed_pairs = excluded.completed_pairs, late_minutes = excluded.late_minutes, is_invalid = excluded.is_invalid,
      invalidated_at = excluded.invalidated_at, updated_by_branch_admin_id = excluded.updated_by_branch_admin_id, updated_at = now()
    where s.shift = excluded.shift;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'This day was just changed. Refresh and try again.' using errcode = '40001';
    end if;

    if (v_plan->>'pairs')::integer > 0 then
      -- On a day that is already closed for the branch this is the TAFI Admin's own change, as in Attendance.
      v_locked := private.attendance_day_locked(r.branch_id, r.attendance_date);
      insert into public.employee_attendance as a (employee_id, attendance_date, shift, status, late_minutes, daily_rate_snapshot,
        submitted_by, submitted_by_tafi_admin_id, updated_at)
      values (r.employee_id, r.attendance_date, case when v_invalid then null else v_plan->>'shift' end, v_plan->>'status',
        case when v_invalid then 0 else (v_plan->>'late_after')::integer end, v_employee.daily_rate,
        case when v_locked then null else r.requested_by_branch_admin_id end, case when v_locked then v_tafi end, now())
      on conflict (employee_id, attendance_date) do update
      set shift = excluded.shift, status = excluded.status, late_minutes = excluded.late_minutes,
        submitted_by = excluded.submitted_by, submitted_by_tafi_admin_id = excluded.submitted_by_tafi_admin_id, updated_at = now()
      where a.status in ('not_marked', 'absent', 'half_day', 'present', 'present_late');
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'This day was just changed. Refresh and try again.' using errcode = '40001';
      end if;
      insert into public.branch_facial_attendance_log as l (branch_id, employee_code, attendance_date, recorded_by_branch_admin_id)
      values (r.branch_id, v_employee.employee_code, r.attendance_date, r.requested_by_branch_admin_id)
      on conflict (branch_id, employee_code, attendance_date) do update
      set recorded_by_branch_admin_id = excluded.recorded_by_branch_admin_id, recorded_at = now();
    end if;
  end if;

  update public.attendance_time_request t
  set status = case when p_accept then 'accepted' else 'rejected' end,
    shift = coalesce(v_plan->>'shift', t.shift), scans_before = r.scans_before,
    late_before = coalesce((v_plan->>'late_before')::integer, t.late_before),
    late_after = coalesce((v_plan->>'late_after')::integer, t.late_after),
    status_after = coalesce(v_plan->>'status', t.status_after),
    decided_by = auth.uid(), decided_at = now(), decision_note = v_note,
    decided_name = coalesce((select u.full_name from public.app_user u where u.auth_user_id = auth.uid()), 'TAFI Admin')
  where t.id = r.id
  returning t.* into r;

  perform private.audit(case when p_accept then 'attendance_time_accepted' else 'attendance_time_rejected' end, v_employee.id, v_employee.name,
    jsonb_strip_nulls(jsonb_build_object('branch_id', r.branch_id, 'attendance_date', r.attendance_date, 'reason', r.reason, 'note', v_note,
      'time_in', r.in_1, 'time_out', r.out_1, 'second_time_in', r.in_2, 'second_time_out', r.out_2,
      'late_minutes_before', case when p_accept then r.late_before end, 'late_minutes_after', case when p_accept then r.late_after end)));
  if r.requested_by is not null then
    perform private.attendance_time_push(array[r.requested_by], case when p_accept then 'Time request accepted' else 'Time request rejected' end,
      format('%s, %s.%s', v_employee.name, to_char(r.attendance_date, 'Mon FMDD'), coalesce(' ' || v_note, '')));
  end if;
  return private.attendance_time_request_json(r);
end;
$$;

-- The Owner can see the requests, not answer them.
insert into private.device_scope_rpc (scope, rpc_name) values ('owner_view', 'tafi_admin_list_attendance_time');

do $$
declare
  f text;
begin
  foreach f in array array[
    'private.time_request_branch_admin(uuid)', 'private.attendance_day_scans(uuid, uuid, date)',
    'private.attendance_time_plan(uuid, uuid, date, text, time[], boolean)', 'private.attendance_time_push(uuid[], text, text)',
    'private.attendance_time_request_json(public.attendance_time_request)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.branch_admin_get_attendance_day(uuid, text, date)',
    'public.branch_admin_request_attendance_time(uuid, text, date, text, text, time, time, time, time)',
    'public.branch_admin_cancel_attendance_time(uuid, uuid)', 'public.branch_admin_list_attendance_time(uuid)',
    'public.tafi_admin_list_attendance_time(uuid)', 'public.tafi_admin_decide_attendance_time(uuid, uuid, boolean, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
