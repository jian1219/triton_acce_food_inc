-- Overtime on the face attendance (attendance tablet and phone).
-- Once an employee has timed out (for the break between the two parts of the shift, or for the day),
-- the next scan does not record anything by itself: the screen shows an "Overtime (name)" button.
--   button             -> overtime time in
--   next scan, button  -> overtime time out
-- The time between is rounded up to whole hours (2:10 PM - 4:00 PM = 2 hours) and added to the
-- employee's overtime hours of that day, with the payroll period's overtime pay worked out again.
-- Overtime is kept apart from the shift scans: late minutes, half day and present do not change.

create table public.branch_facial_overtime (
  id bigint generated always as identity primary key,
  branch_id uuid not null references public.branch (id) on delete cascade,
  employee_id uuid not null references public.employee (id) on delete cascade,
  overtime_date date not null,
  time_in_at timestamptz not null default now(),
  time_out_at timestamptz,
  hours numeric check (hours between 0 and 24),
  recorded_by_branch_admin_id uuid not null references public.branch_admin (id) on delete restrict,
  in_source text not null check (in_source in ('tablet', 'phone')),
  out_source text check (out_source in ('tablet', 'phone')),
  in_by_auth_user_id uuid,
  out_by_auth_user_id uuid,
  constraint branch_facial_overtime_times check (time_out_at is null or time_out_at >= time_in_at),
  constraint branch_facial_overtime_done check ((time_out_at is null) = (hours is null))
);
create unique index branch_facial_overtime_one_open on public.branch_facial_overtime (employee_id, overtime_date) where time_out_at is null;
create index branch_facial_overtime_branch_date on public.branch_facial_overtime (branch_id, overtime_date);

create table public.branch_facial_overtime_photo (
  overtime_id bigint not null references public.branch_facial_overtime (id) on delete cascade,
  punch_type text not null check (punch_type in ('in', 'out')),
  image_data bytea not null,
  similarity numeric,
  captured_at timestamptz not null default now(),
  primary key (overtime_id, punch_type)
);
create index branch_facial_overtime_photo_captured on public.branch_facial_overtime_photo (captured_at);

alter table public.branch_facial_overtime enable row level security;
alter table public.branch_facial_overtime_photo enable row level security;
revoke all on public.branch_facial_overtime, public.branch_facial_overtime_photo from public, anon, authenticated;

create trigger branch_facial_overtime_live_update
after insert or delete or update on public.branch_facial_overtime
for each statement execute function private.broadcast_table_change();

-- Adds (or, with a minus, takes back) overtime hours of one day, and works out the overtime pay of
-- the payroll period again the same way as Other Addition Pay: daily rate / 8 x hours.
create function private.add_overtime_hours(p_branch_id uuid, p_admin_id uuid, p_employee_id uuid, p_date date, p_hours numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_employee public.employee;
  v_start date;
  v_end date;
begin
  select * into strict v_employee from public.employee e where e.id = p_employee_id and e.branch_id = p_branch_id for update;

  if p_hours > 0 then
    insert into public.branch_employee_overtime_hours as o (branch_id, employee_code, overtime_date, hours, created_by_branch_admin_id, updated_at)
    values (p_branch_id, v_employee.employee_code, p_date, least(24, p_hours), p_admin_id, now())
    on conflict (branch_id, employee_code, overtime_date) do update
    set hours = least(24, o.hours + excluded.hours),
      created_by_branch_admin_id = excluded.created_by_branch_admin_id,
      created_by_tafi_admin_id = null,
      updated_at = now();
  else
    update public.branch_employee_overtime_hours o set hours = greatest(0, o.hours + p_hours), updated_at = now()
    where o.branch_id = p_branch_id and o.employee_code = v_employee.employee_code and o.overtime_date = p_date;
    if not found then return; end if; -- the hours were already removed by hand
  end if;

  if (select b.payroll_frequency from public.branch b where b.id = p_branch_id) = 'semi_monthly' then
    v_start := date_trunc('month', p_date)::date + case when extract(day from p_date) > 15 then 15 else 0 end;
    v_end := case when extract(day from p_date) > 15
      then (date_trunc('month', p_date) + interval '1 month - 1 day')::date else v_start + 14 end;
  else
    select b.start_date, b.end_date into v_start, v_end from public.attendance_period_bounds(p_date) b;
  end if;

  insert into public.branch_employee_payroll_addition (
    branch_id, employee_code, period_start, period_end, addition_type, amount, created_by_branch_admin_id)
  select p_branch_id, v_employee.employee_code, v_start, v_end, 'overtime_pay',
    round(v_employee.daily_rate / 8 * coalesce(sum(o.hours), 0), 2), p_admin_id
  from public.branch_employee_overtime_hours o
  where o.branch_id = p_branch_id and o.employee_code = v_employee.employee_code and o.overtime_date between v_start and v_end
  on conflict (branch_id, employee_code, period_start, addition_type) do update
  set period_end = excluded.period_end, amount = excluded.amount,
    created_by_branch_admin_id = excluded.created_by_branch_admin_id, created_by_tafi_admin_id = null, updated_at = now();
end;
$$;

-- What a scan of this employee means for overtime right now:
--   open  = overtime started and not timed out (past midnight it can still be timed out until 5 AM)
--   ready = timed out of the shift, and the next time in (if any) is not open yet
--   none  = the scan is a normal time in / time out
create function private.facial_overtime_state(p_branch_id uuid, p_employee_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_now timestamp := timezone('Asia/Manila', now());
  v_open public.branch_facial_overtime;
  v_state public.branch_facial_attendance_scan_state;
  v_second_start timestamp;
begin
  select * into v_open from public.branch_facial_overtime o
  where o.branch_id = p_branch_id and o.employee_id = p_employee_id and o.time_out_at is null
    and (o.overtime_date = v_now::date or (o.overtime_date = v_now::date - 1 and v_now::time < time '05:00'))
  order by o.time_in_at desc limit 1;
  if found then
    return jsonb_build_object('state', 'open', 'id', v_open.id, 'started_at', v_open.time_in_at);
  end if;

  select * into v_state from public.branch_facial_attendance_scan_state s
  where s.branch_id = p_branch_id and s.employee_id = p_employee_id and s.attendance_date = v_now::date;
  if not found or v_state.is_invalid or v_state.completed_pairs = 0 or private.attendance_day_locked(p_branch_id, v_now::date) then
    return jsonb_build_object('state', 'none');
  end if;
  if v_state.next_punch_number = 5 then
    return jsonb_build_object('state', 'ready');
  end if;
  if v_state.next_punch_number = 3 then
    select w.second_start into v_second_start from public.branch_facial_shift_windows(v_state.shift, v_now::date) w;
    if v_now < v_second_start - make_interval(mins => (select r.in_opens_minutes from private.attendance_scan_rules() r)) then
      return jsonb_build_object('state', 'ready');
    end if;
  end if;
  return jsonb_build_object('state', 'none');
end;
$$;

-- The overtime button was pressed: p_action 'in' starts the overtime, 'out' ends it and saves the hours.
create function private.facial_overtime_punch(
  p_branch_id uuid, p_admin_id uuid, p_employee_code text, p_action text, p_source text, p_photo_base64 text, p_similarity numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_employee public.employee;
  v_state jsonb;
  v_row public.branch_facial_overtime;
  v_image bytea;
begin
  select * into v_employee from public.employee e
  where e.branch_id = p_branch_id and e.employee_code = trim(p_employee_code) and e.employment_status = 'active'
  for update; -- two taps at the same moment wait for each other
  if not found then
    raise exception 'Active employee was not found in this branch' using errcode = '22023';
  end if;
  if not exists (select 1 from public.branch_employee_face_template t where t.branch_id = p_branch_id and t.employee_id = v_employee.id) then
    raise exception 'This employee does not have a face enrollment' using errcode = '22023';
  end if;
  v_state := private.facial_overtime_state(p_branch_id, v_employee.id);

  if p_action = 'in' then
    if v_state->>'state' = 'open' then
      raise exception 'Overtime already started at %', to_char(timezone('Asia/Manila', (v_state->>'started_at')::timestamptz), 'FMHH12:MI AM') using errcode = '22023';
    elsif v_state->>'state' <> 'ready' then
      raise exception 'Overtime can start only after the time out. Scan again.' using errcode = '22023';
    end if;
    insert into public.branch_facial_overtime (branch_id, employee_id, overtime_date, recorded_by_branch_admin_id, in_source, in_by_auth_user_id)
    values (p_branch_id, v_employee.id, timezone('Asia/Manila', now())::date, p_admin_id, p_source, auth.uid())
    returning * into v_row;
  elsif p_action = 'out' then
    if v_state->>'state' <> 'open' then
      raise exception 'There is no overtime to time out. Scan again.' using errcode = '22023';
    end if;
    select * into v_row from public.branch_facial_overtime o where o.id = (v_state->>'id')::bigint;
    if private.attendance_day_locked(p_branch_id, v_row.overtime_date) then
      raise exception 'This attendance period is locked. Ask TAFI Admin to unlock it.' using errcode = '55000';
    end if;
    -- Counted from the minutes people see on the screen, then rounded up to whole hours.
    update public.branch_facial_overtime o
    set time_out_at = now(), out_source = p_source, out_by_auth_user_id = auth.uid(), recorded_by_branch_admin_id = p_admin_id,
      hours = ceil(extract(epoch from date_trunc('minute', now()) - date_trunc('minute', o.time_in_at)) / 3600)
    where o.id = v_row.id
    returning * into v_row;
    if v_row.hours > 0 then
      perform private.add_overtime_hours(p_branch_id, p_admin_id, v_employee.id, v_row.overtime_date, v_row.hours);
    end if;
  else
    raise exception 'Choose overtime time in or time out' using errcode = '22023';
  end if;

  -- The photo is a record only: a missing or broken one never stops the overtime.
  begin
    v_image := decode(regexp_replace(coalesce(p_photo_base64, ''), '^data:image/[a-z]+;base64,', ''), 'base64');
  exception when others then
    v_image := null;
  end;
  if length(v_image) between 500 and 200000 and substring(v_image from 1 for 3) = '\xffd8ff'::bytea then
    insert into public.branch_facial_overtime_photo (overtime_id, punch_type, image_data, similarity)
    values (v_row.id, p_action, v_image, p_similarity);
    delete from public.branch_facial_overtime_photo where captured_at < now() - interval '60 days';
  end if;

  perform private.audit('face_overtime_' || p_action, v_employee.id, v_employee.name::text, jsonb_build_object(
    'overtime_date', v_row.overtime_date, 'time_in', v_row.time_in_at, 'time_out', v_row.time_out_at, 'hours', v_row.hours, 'source', p_source));

  return jsonb_build_object('result', 'overtime_' || p_action, 'started_at', v_row.time_in_at, 'ended_at', v_row.time_out_at,
    'hours', v_row.hours, 'recorded_at', now(), 'employee_code', v_employee.employee_code, 'employee_name', v_employee.name,
    -- After the overtime time out: the second part of the shift is already open, scan again to time in.
    'time_in_open', p_action = 'out' and exists (
      select 1 from public.branch_facial_attendance_scan_state s
      where s.branch_id = p_branch_id and s.employee_id = v_employee.id and s.attendance_date = timezone('Asia/Manila', now())::date
        and s.next_punch_number = 3 and not s.is_invalid and private.facial_overtime_state(p_branch_id, v_employee.id)->>'state' = 'none'));
end;
$$;

-- Deletes one overtime record and takes its hours back.
create function private.delete_facial_overtime(p_row public.branch_facial_overtime)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.attendance_day_locked(p_row.branch_id, p_row.overtime_date) then
    raise exception 'This attendance period is locked. Ask TAFI Admin to unlock it.' using errcode = '55000';
  end if;
  delete from public.branch_facial_overtime o where o.id = p_row.id;
  if p_row.hours > 0 then
    perform private.add_overtime_hours(p_row.branch_id, p_row.recorded_by_branch_admin_id, p_row.employee_id, p_row.overtime_date, -p_row.hours);
  end if;
  perform private.audit('face_overtime_deleted', p_row.employee_id,
    (select e.name::text from public.employee e where e.id = p_row.employee_id), jsonb_build_object(
      'overtime_date', p_row.overtime_date, 'time_in', p_row.time_in_at, 'time_out', p_row.time_out_at, 'hours', p_row.hours));
end;
$$;

-- ---- attendance tablet -----------------------------------------------------------------------------
-- A scan on the tablet: overtime_ready / overtime_open when the overtime button should show,
-- otherwise the normal time in / time out is recorded as before.
create function public.attendance_tablet_scan(p_session_token uuid, p_attendance_date date, p_employee_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_employee_id uuid;
  v_overtime jsonb;
begin
  select e.id into v_employee_id from public.employee e
  where e.branch_id = v_branch_id and e.employee_code = trim(p_employee_code) and e.employment_status = 'active';
  if v_employee_id is not null then
    v_overtime := private.facial_overtime_state(v_branch_id, v_employee_id);
    if v_overtime->>'state' <> 'none' then
      return jsonb_build_object('result', 'overtime_' || (v_overtime->>'state'), 'started_at', v_overtime->'started_at');
    end if;
  end if;
  return jsonb_build_object('result', public.branch_admin_mark_facial_attendance(p_session_token, p_attendance_date, p_employee_code));
end;
$$;

create function public.attendance_tablet_overtime(
  p_session_token uuid, p_employee_code text, p_action text, p_photo_base64 text default null, p_similarity numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_admin_id uuid;
begin
  select s.branch_admin_id into v_admin_id from public.branch_admin_session s where s.session_token = p_session_token;
  return private.facial_overtime_punch(v_branch_id, v_admin_id, p_employee_code, p_action, 'tablet', p_photo_base64, p_similarity);
end;
$$;

-- ---- lists -----------------------------------------------------------------------------------------
create function public.branch_admin_list_face_overtime(p_session_token uuid, p_start_date date, p_end_date date)
returns table (overtime_id bigint, employee_code text, employee_name text, overtime_date date, time_in_at timestamptz, time_out_at timestamptz, hours numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
begin
  return query select o.id, e.employee_code::text, e.name::text, o.overtime_date, o.time_in_at, o.time_out_at, o.hours
  from public.branch_facial_overtime o join public.employee e on e.id = o.employee_id
  where o.branch_id = v_branch_id and o.overtime_date between p_start_date and p_end_date
  order by o.time_in_at desc;
end;
$$;

create function public.branch_admin_delete_face_overtime(p_session_token uuid, p_overtime_id bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_row public.branch_facial_overtime;
begin
  select * into v_row from public.branch_facial_overtime o where o.id = p_overtime_id and o.branch_id = v_branch_id for update;
  if not found then raise exception 'This overtime no longer exists' using errcode = '22023'; end if;
  perform private.delete_facial_overtime(v_row);
  return true;
end;
$$;

create function public.tafi_admin_list_face_overtime(p_session_token uuid, p_branch_id uuid, p_start_date date, p_end_date date)
returns table (overtime_id bigint, employee_code text, employee_name text, overtime_date date, time_in_at timestamptz, time_out_at timestamptz, hours numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.tafi_admin_session s where s.session_token = p_session_token and s.expires_at > now()) then
    raise exception 'Invalid or expired TAFI Admin session' using errcode = '28000';
  end if;
  return query select o.id, e.employee_code::text, e.name::text, o.overtime_date, o.time_in_at, o.time_out_at, o.hours
  from public.branch_facial_overtime o join public.employee e on e.id = o.employee_id
  where o.branch_id = p_branch_id and o.overtime_date between p_start_date and p_end_date
  order by o.time_in_at desc;
end;
$$;

create function public.sa_list_face_overtime(p_date date, p_branch_id uuid default null)
returns table (overtime_id bigint, branch_id uuid, branch_name text, employee_code text, employee_name text, employee_position text,
  punch_type text, recorded_at timestamptz, hours numeric, source text, photo text, similarity numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_super_admin();
  return query
  select o.id, o.branch_id, b.name::text, e.employee_code::text, e.name::text, e.position::text, t.kind, t.at, o.hours, t.src,
    case when ph.image_data is null then null else 'data:image/jpeg;base64,' || translate(encode(ph.image_data, 'base64'), E'\n', '') end,
    ph.similarity
  from public.branch_facial_overtime o
  join public.employee e on e.id = o.employee_id
  join public.branch b on b.id = o.branch_id
  cross join lateral (values ('in', o.time_in_at, o.in_source), ('out', o.time_out_at, o.out_source)) as t(kind, at, src)
  left join public.branch_facial_overtime_photo ph on ph.overtime_id = o.id and ph.punch_type = t.kind
  where o.overtime_date = p_date and (p_branch_id is null or o.branch_id = p_branch_id) and t.at is not null
  order by b.name, e.name, t.at;
end;
$$;

create function public.sa_delete_face_overtime(p_overtime_id bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_row public.branch_facial_overtime;
begin
  perform private.require_super_admin();
  select * into v_row from public.branch_facial_overtime o where o.id = p_overtime_id for update;
  if not found then raise exception 'This overtime no longer exists' using errcode = '22023'; end if;
  perform private.delete_facial_overtime(v_row);
  return true;
end;
$$;

-- The tablet may scan, use the overtime button and show today's overtime; the Owner may view it.
insert into private.device_scope_rpc (scope, rpc_name) values
  ('attendance', 'attendance_tablet_scan'), ('attendance', 'attendance_tablet_overtime'),
  ('attendance', 'branch_admin_list_face_overtime'), ('owner_view', 'tafi_admin_list_face_overtime')
on conflict do nothing;

-- ---- phone -----------------------------------------------------------------------------------------
-- p_overtime: 'ask' = the app can show the overtime button, 'in' / 'out' = the button was pressed
-- (sent with the same face reading, which is checked again). Apps opened before this change send
-- nothing and work as before.
drop function public.phone_face_attendance_punch(jsonb, text, boolean, boolean);
CREATE OR REPLACE FUNCTION public.phone_face_attendance_punch(p_embedding jsonb, p_photo_base64 text, p_retry boolean DEFAULT false, p_identify boolean DEFAULT false, p_overtime text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_employee public.employee := private.phone_attendance_employee();
  v_setting public.phone_face_attendance_setting;
  v_today date := timezone('Asia/Manila', now())::date;
  v_now time := timezone('Asia/Manila', now())::time;
  v_own double precision;
  v_other double precision;
  v_ids uuid[];
  v_sims double precision[];
  v_target public.employee; -- whose attendance is recorded
  v_ok boolean;
  v_image bytea;
  v_admin_id uuid;
  v_mode text;
  v_result text;
  v_punch_id bigint;
  v_overtime jsonb;
begin
  select * into v_setting from public.phone_face_attendance_setting s where s.branch_id = v_employee.branch_id;
  if not coalesce(v_setting.enabled, false) then
    raise exception 'Phone face attendance is turned off for your branch. Use the attendance tablet.' using errcode = '42501';
  end if;
  if v_now < v_setting.start_time or v_now > v_setting.end_time then
    raise exception 'Phone face attendance works from % to % only.',
      to_char(v_setting.start_time, 'FMHH12:MI AM'), to_char(v_setting.end_time, 'FMHH12:MI AM') using errcode = '42501';
  end if;

  if v_setting.wifi_required and not private.on_store_wifi(v_employee.branch_id) then
    raise exception 'Connect this phone to the store WiFi first, then try again. Mobile data must be off.' using errcode = '42501';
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

  if p_identify then
    -- Like Check face and the attendance tablet: the face is compared with every active employee
    -- of the branch (enrolled looks and learned look), and the closest one is recorded when they
    -- are at least 45% similar and 8 points ahead of the next closest person.
    select array_agg(x.employee_id order by x.s desc), array_agg(x.s order by x.s desc) into v_ids, v_sims
    from (
      select f.employee_id, max(private.face_cosine(p_embedding, f.embedding)) as s
      from (
        select t.employee_id, t.embedding from public.branch_employee_face_template t
        join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id and e.employment_status = 'active'
        where t.branch_id = v_employee.branch_id
        union all
        select l.employee_id, l.embedding from public.branch_employee_face_learned l
        join public.employee e on e.id = l.employee_id and e.branch_id = l.branch_id and e.employment_status = 'active'
        where l.branch_id = v_employee.branch_id
          and exists (select 1 from public.branch_employee_face_template t where t.employee_id = l.employee_id and t.branch_id = l.branch_id)
      ) f
      where jsonb_array_length(f.embedding) = 128
      group by f.employee_id
    ) x;
    if v_ids is null then
      raise exception 'No faces are enrolled in your branch yet. Ask your manager to enroll them.' using errcode = '22023';
    end if;
    v_own := v_sims[1];
    v_other := v_sims[2];
    v_ok := v_own >= 0.45 and (v_other is null or v_own - v_other >= 0.08);
    if v_ok then
      select * into v_target from public.employee e where e.id = v_ids[1];
    end if;
  else
    -- Apps opened before this change: the face must be the signed-in person's.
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
    v_ok := v_own is not null and v_own >= 0.45 and (v_other is null or v_own - v_other >= 0.05);
    if v_ok then v_target := v_employee; end if;
  end if;

  -- Every check is kept (scores only, no picture): employee_id is the signed-in person,
  -- matched_employee_id who was recorded, own/other the closest and next closest scores.
  insert into public.phone_face_attendance_attempt
    (employee_id, branch_id, own_similarity, other_similarity, matched, matched_employee_id)
  values (v_employee.id, v_employee.branch_id, v_own, v_other, coalesce(v_ok, false), v_target.id);
  -- No match is an answer, not an error: the phone keeps scanning and tries again.
  if not coalesce(v_ok, false) then
    if not p_retry then
      raise exception 'Your face did not match. Face the camera in good light, remove the mask or cap, and try again.' using errcode = '22023';
    end if;
    return jsonb_build_object('result', 'no_match',
      'similarity', round(coalesce(v_own, 0)::numeric, 4),
      'other_similarity', round(coalesce(v_other, 0)::numeric, 4),
      'needed', 0.45);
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

  if p_overtime in ('in', 'out') then
    return private.facial_overtime_punch(v_employee.branch_id, v_admin_id, v_target.employee_code, p_overtime, 'phone', p_photo_base64, round(v_own::numeric, 4));
  elsif p_overtime is not null then
    v_overtime := private.facial_overtime_state(v_employee.branch_id, v_target.id);
    if v_overtime->>'state' <> 'none' then
      return jsonb_build_object('result', 'overtime_' || (v_overtime->>'state'), 'started_at', v_overtime->'started_at',
        'employee_code', v_target.employee_code, 'employee_name', v_target.name);
    end if;
  end if;

  v_result := private.facial_mark_attendance(v_employee.branch_id, v_admin_id, v_today, v_target.employee_code);

  if v_result not in ('already_recorded', 'invalid') then
    select p.id into v_punch_id from public.branch_facial_attendance_punch p
    where p.branch_id = v_employee.branch_id and p.employee_id = v_target.id and p.attendance_date = v_today
    order by p.punch_number desc limit 1;
    update public.branch_facial_attendance_punch
    set source = 'phone', recorded_by_auth_user_id = auth.uid()
    where id = v_punch_id;
    insert into public.branch_facial_punch_photo (punch_id, branch_id, employee_id, image_data, similarity)
    values (v_punch_id, v_employee.branch_id, v_target.id, v_image, round(v_own::numeric, 4))
    on conflict do nothing;
    perform private.audit('phone_face_attendance', v_target.id, v_target.name::text,
      jsonb_build_object('result', v_result, 'similarity', round(v_own::numeric, 3),
        'phone_of', v_employee.name::text, 'phone_of_employee_id', v_employee.id));
  end if;

  return jsonb_build_object('result', v_result, 'similarity', round(v_own::numeric, 4), 'recorded_at', now(),
    'employee_code', v_target.employee_code, 'employee_name', v_target.name);
end;
$function$;

CREATE OR REPLACE FUNCTION public.phone_face_attendance_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_employee public.employee := private.phone_attendance_employee();
  v_setting public.phone_face_attendance_setting;
  v_today date := timezone('Asia/Manila', now())::date;
  v_now time := timezone('Asia/Manila', now())::time;
  v_state public.branch_facial_attendance_scan_state;
  v_day_status text;
  v_on_wifi boolean;
begin
  select a.status into v_day_status from public.employee_attendance a
  where a.employee_id = v_employee.id and a.attendance_date = v_today;
  select * into v_setting from public.phone_face_attendance_setting s where s.branch_id = v_employee.branch_id;
  select * into v_state from public.branch_facial_attendance_scan_state st
  where st.branch_id = v_employee.branch_id and st.employee_id = v_employee.id and st.attendance_date = v_today;
  v_on_wifi := private.on_store_wifi(v_employee.branch_id);
  -- Kept so the Super Admin can see which connections the branch's phones use, and pick the store's.
  if coalesce(v_setting.enabled, false) then
    perform private.note_store_connection(v_employee.branch_id, 'phone', v_employee.name::text);
  end if;
  return jsonb_build_object(
    'wifi_required', coalesce(v_setting.wifi_required, false),
    'on_store_wifi', v_on_wifi,
    'enabled', coalesce(v_setting.enabled, false),
    'open_now', coalesce(v_setting.enabled, false) and v_now between v_setting.start_time and v_setting.end_time,
    'start_time', v_setting.start_time,
    'end_time', v_setting.end_time,
    'branch_name', (select b.name from public.branch b where b.id = v_employee.branch_id),
    'employee_code', v_employee.employee_code,
    'employee_name', v_employee.name,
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
    'overtime_state', private.facial_overtime_state(v_employee.branch_id, v_employee.id)->>'state',
    'overtime', coalesce((
      select jsonb_agg(jsonb_build_object('time_in_at', o.time_in_at, 'time_out_at', o.time_out_at, 'hours', o.hours) order by o.time_in_at)
      from public.branch_facial_overtime o
      where o.branch_id = v_employee.branch_id and o.employee_id = v_employee.id and o.overtime_date = v_today), '[]'::jsonb),
    'punches', coalesce((
      select jsonb_agg(jsonb_build_object('punch_number', p.punch_number, 'punch_type', p.punch_type,
        'shift_block', p.shift_block, 'recorded_at', p.recorded_at, 'source', p.source) order by p.punch_number)
      from public.branch_facial_attendance_punch p
      where p.branch_id = v_employee.branch_id and p.employee_id = v_employee.id and p.attendance_date = v_today), '[]'::jsonb)
  );
end;
$function$;

revoke all on function private.add_overtime_hours(uuid, uuid, uuid, date, numeric), private.facial_overtime_state(uuid, uuid),
  private.facial_overtime_punch(uuid, uuid, text, text, text, text, numeric),
  private.delete_facial_overtime(public.branch_facial_overtime) from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.attendance_tablet_scan(uuid, date, text)', 'public.attendance_tablet_overtime(uuid, text, text, text, numeric)',
    'public.branch_admin_list_face_overtime(uuid, date, date)', 'public.branch_admin_delete_face_overtime(uuid, bigint)',
    'public.tafi_admin_list_face_overtime(uuid, uuid, date, date)', 'public.sa_list_face_overtime(date, uuid)',
    'public.sa_delete_face_overtime(bigint)', 'public.phone_face_attendance_punch(jsonb, text, boolean, boolean, text)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
