-- Shift schedules per branch, edited by the Super Admin (Control Center > Shift schedules).
--
-- Before, every branch had the same three shifts written into the database functions and the
-- screens: '9am-2pm | 6pm-9pm', '11am-4pm | 6pm-9pm' and '1pm-9pm'.
--
-- * attendance_shift: one row per distinct set of times. Its code is made from the times
--   (for example '9:30am-2pm | 6pm-9pm'), so the same code always means the same times and a
--   code is never changed or deleted. Attendance already recorded keeps the times it was
--   recorded with, even after a branch's schedule changes.
-- * branch_attendance_shift: the shifts each branch uses. Every branch starts with the three
--   old shifts; new branches get them too.
-- * Facial attendance (tablet and phone), the scan-window expiry, deleting a scan, the progress
--   views and the manual attendance save now read the times from these tables instead of the
--   three fixed names. The rules stay the same: scan in from 15 minutes before a block starts,
--   late minutes count from the block's start, the last time out is allowed until 11:30 PM.
-- * When the Super Admin changes a shift's times, employees of that branch assigned to it move
--   to the new times; when a shift is removed, their assigned shift is cleared (the shift is then
--   guessed from the first scan time, as for anyone without an assigned shift).

create table public.attendance_shift (
  code text primary key,
  first_start time not null,
  first_end time not null,
  second_start time,
  second_end time,
  created_at timestamptz not null default now(),
  constraint attendance_shift_first_check check (first_start < first_end),
  constraint attendance_shift_second_check check (
    (second_start is null and second_end is null)
    or (second_start is not null and second_end is not null and first_end < second_start and second_start < second_end)
  ),
  constraint attendance_shift_end_check check (coalesce(second_end, first_end) <= time '23:00')
);
alter table public.attendance_shift enable row level security;

create table public.branch_attendance_shift (
  branch_id uuid not null references public.branch (id) on delete cascade,
  shift_code text not null references public.attendance_shift (code),
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (branch_id, shift_code)
);
alter table public.branch_attendance_shift enable row level security;

-- '9:30am', '2pm', '12pm'.
create function private.attendance_time_label(p_time time)
returns text
language sql
immutable
set search_path = ''
as $$
  select (case when extract(hour from p_time)::integer % 12 = 0 then 12 else extract(hour from p_time)::integer % 12 end)::text
    || case when extract(minute from p_time)::integer > 0 then ':' || lpad(extract(minute from p_time)::integer::text, 2, '0') else '' end
    || case when extract(hour from p_time)::integer < 12 then 'am' else 'pm' end;
$$;

create function private.attendance_shift_code(p_first_start time, p_first_end time, p_second_start time, p_second_end time)
returns text
language sql
immutable
set search_path = ''
as $$
  select private.attendance_time_label(p_first_start) || '-' || private.attendance_time_label(p_first_end)
    || case when p_second_start is null then ''
       else ' | ' || private.attendance_time_label(p_second_start) || '-' || private.attendance_time_label(p_second_end) end;
$$;
revoke all on function private.attendance_time_label(time) from public, anon, authenticated;
revoke all on function private.attendance_shift_code(time, time, time, time) from public, anon, authenticated;

insert into public.attendance_shift (code, first_start, first_end, second_start, second_end) values
  ('9am-2pm | 6pm-9pm', '09:00', '14:00', '18:00', '21:00'),
  ('11am-4pm | 6pm-9pm', '11:00', '16:00', '18:00', '21:00'),
  ('1pm-9pm', '13:00', '21:00', null, null);

do $$
begin
  if exists (select 1 from public.attendance_shift s
    where s.code <> private.attendance_shift_code(s.first_start, s.first_end, s.second_start, s.second_end)) then
    raise exception 'Shift codes do not match their times';
  end if;
end;
$$;

insert into public.branch_attendance_shift (branch_id, shift_code, sort_order)
select b.id, s.code, s.ord
from public.branch b
cross join (values ('9am-2pm | 6pm-9pm', 1), ('11am-4pm | 6pm-9pm', 2), ('1pm-9pm', 3)) as s(code, ord);

-- New branches start with the three usual shifts.
create function private.branch_default_shifts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.branch_attendance_shift (branch_id, shift_code, sort_order)
  values (new.id, '9am-2pm | 6pm-9pm', 1), (new.id, '11am-4pm | 6pm-9pm', 2), (new.id, '1pm-9pm', 3)
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.branch_default_shifts() from public, anon, authenticated;
create trigger branch_default_shifts after insert on public.branch
  for each row execute function private.branch_default_shifts();

-- The fixed lists of shift names give way to the shift table.
alter table public.employee drop constraint if exists employee_assigned_shift_check;
alter table public.employee_attendance drop constraint if exists employee_attendance_shift_check;
alter table public.branch_facial_attendance_scan_state drop constraint if exists branch_facial_attendance_scan_state_shift_check;
alter table public.employee
  add constraint employee_assigned_shift_fkey foreign key (assigned_shift) references public.attendance_shift (code);
alter table public.employee_attendance
  add constraint employee_attendance_shift_fkey foreign key (shift) references public.attendance_shift (code);
alter table public.branch_facial_attendance_scan_state
  add constraint branch_facial_attendance_scan_state_shift_fkey foreign key (shift) references public.attendance_shift (code);

-- Helpers the attendance functions use in place of the fixed names.
create function public.attendance_shift_exists(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.attendance_shift s where s.code = p_code);
$$;

-- One block of time (two scans), like the old '1pm-9pm'.
create function public.attendance_shift_is_single(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.attendance_shift s where s.code = p_code and s.second_start is null);
$$;

-- Two blocks of time (four scans), like the old '9am-2pm | 6pm-9pm'.
create function public.attendance_shift_is_split(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.attendance_shift s where s.code = p_code and s.second_start is not null);
$$;

create or replace function public.branch_facial_shift_windows(p_shift text, p_attendance_date date)
returns table (first_start timestamp without time zone, first_end timestamp without time zone,
  second_start timestamp without time zone, second_end timestamp without time zone, required_scans smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select p_attendance_date + s.first_start, p_attendance_date + s.first_end,
    p_attendance_date + s.second_start, p_attendance_date + s.second_end,
    case when s.second_start is null then 2::smallint else 4::smallint end
  from (select 1) as anchor
  left join public.attendance_shift s on s.code = p_shift;
$$;

-- The shift to use for someone with no assigned shift: the branch's block (first or second part
-- of a shift) that started most recently, counting from 15 minutes before its start, and has not
-- ended yet. With the usual shifts this gives the same answer as before.
create function public.branch_facial_attendance_shift_for_time(p_branch_id uuid, p_now_local timestamp without time zone)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select blocks.code
  from public.branch_attendance_shift bs
  join public.attendance_shift s on s.code = bs.shift_code
  cross join lateral (values (s.code, s.first_start, s.first_end), (s.code, s.second_start, s.second_end)) as blocks(code, starts, ends)
  where bs.branch_id = p_branch_id
    and blocks.starts is not null
    and p_now_local::time >= blocks.starts - interval '15 minutes'
    and p_now_local::time <= blocks.ends
  order by blocks.starts desc, bs.sort_order, s.code
  limit 1;
$$;

-- Rewrite the attendance functions that still name the three fixed shifts.
do $mig$
declare
  r record;
  v_def text;
  v_new text;
begin
  for r in
    select p.oid, n.nspname || '.' || p.proname as name
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname || '.' || p.proname in (
      'private.facial_mark_attendance',
      'public.branch_admin_delete_facial_punch',
      'public.branch_admin_get_facial_attendance_progress',
      'public.branch_admin_save_attendance',
      'public.branch_expire_facial_attendance_scans',
      'public.sa_delete_facial_punch',
      'public.tafi_admin_get_facial_attendance_progress',
      'public.tafi_admin_save_attendance'
    )
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := regexp_replace(v_def,
      '([a-z_]+(\.[a-z_]+)?) not in \(\s*''9am-2pm \| 6pm-9pm'',\s*''11am-4pm \| 6pm-9pm'',\s*''1pm-9pm''\s*\)',
      'not public.attendance_shift_exists(\1)', 'g');
    v_new := regexp_replace(v_new,
      '([a-z_]+(\.[a-z_]+)?) in \(\s*''9am-2pm \| 6pm-9pm'',\s*''11am-4pm \| 6pm-9pm''\s*\)',
      'public.attendance_shift_is_split(\1)', 'g');
    v_new := regexp_replace(v_new, '([a-z_]+(\.[a-z_]+)?) = ''1pm-9pm''', 'public.attendance_shift_is_single(\1)', 'g');
    v_new := replace(v_new, 'public.branch_facial_attendance_shift_for_time(v_now_local)',
      'public.branch_facial_attendance_shift_for_time(v_branch_id, v_now_local)');
    if v_new ~ '9am-2pm|11am-4pm|1pm-9pm' then
      raise exception 'A fixed shift name is still in %', r.name;
    end if;
    if v_new = v_def then
      raise exception 'Nothing was changed in %', r.name;
    end if;
    execute v_new;
  end loop;
end;
$mig$;

-- Branch Admin: the assigned shift must be one of the branch's shifts.
create or replace function public.branch_admin_set_employee_shift(
  p_session_token uuid,
  p_employee_code text,
  p_shift text
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_branch_id uuid;
  v_shift text := nullif(trim(coalesce(p_shift, '')), '');
begin
  select branch_admin.branch_id
  into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  if v_shift is not null and not exists (
    select 1 from public.branch_attendance_shift bs where bs.branch_id = v_branch_id and bs.shift_code = v_shift
  ) then
    raise exception 'Choose one of this branch''s shifts' using errcode = '22023';
  end if;

  update public.employee as e
  set assigned_shift = v_shift,
    updated_at = now()
  where e.branch_id = v_branch_id
    and e.employee_code = trim(p_employee_code)
    and e.employment_status = 'active';
  if not found then
    raise exception 'Active employee was not found in this branch';
  end if;

  return v_shift;
end;
$$;

-- A branch's shifts, for the attendance screens. Give the branch, or (Branch Admin) the session.
create function public.list_branch_attendance_shifts(p_branch_id uuid default null, p_session_token uuid default null)
returns table (code text, first_start time, first_end time, second_start time, second_end time, sort_order integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := p_branch_id;
begin
  if v_branch_id is null and p_session_token is not null then
    select ba.branch_id into v_branch_id
    from public.branch_admin_session s
    join public.branch_admin ba on ba.id = s.branch_admin_id
    where s.session_token = p_session_token and s.expires_at > now();
  end if;
  return query
  select s.code, s.first_start, s.first_end, s.second_start, s.second_end, bs.sort_order
  from public.branch_attendance_shift bs
  join public.attendance_shift s on s.code = bs.shift_code
  where bs.branch_id = v_branch_id
  order by bs.sort_order, s.first_start, s.code;
end;
$$;

-- Every shift's times (also old ones no branch uses any more), to show recorded attendance.
create function public.list_attendance_shift_times()
returns table (code text, first_start time, first_end time, second_start time, second_end time)
language sql
stable
security definer
set search_path = ''
as $$
  select s.code, s.first_start, s.first_end, s.second_start, s.second_end from public.attendance_shift s order by s.code;
$$;

-- Super Admin: every branch's shifts.
create function public.sa_list_branch_shifts()
returns table (branch_id uuid, branch_name text, code text, first_start time, first_end time,
  second_start time, second_end time, sort_order integer, assigned_employees integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select b.id, b.name::text, s.code, s.first_start, s.first_end, s.second_start, s.second_end, bs.sort_order,
    (select count(*)::integer from public.employee e
     where e.branch_id = b.id and e.assigned_shift = s.code and e.employment_status = 'active')
  from public.branch b
  left join public.branch_attendance_shift bs on bs.branch_id = b.id
  left join public.attendance_shift s on s.code = bs.shift_code
  order by b.name, bs.sort_order, s.first_start;
end;
$$;

-- Super Admin: add a shift to a branch (p_old_code null) or change one of its shifts' times.
create function public.sa_save_branch_shift(
  p_branch_id uuid,
  p_old_code text,
  p_first_start time,
  p_first_end time,
  p_second_start time,
  p_second_end time
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch text;
  v_code text;
  v_sort integer;
  v_moved integer := 0;
begin
  perform private.require_super_admin();
  select b.name::text into v_branch from public.branch b where b.id = p_branch_id;
  if v_branch is null then
    raise exception 'Branch not found' using errcode = '22023';
  end if;
  if p_first_start is null or p_first_end is null or p_first_start >= p_first_end then
    raise exception 'The first part of the shift must start before it ends' using errcode = '22023';
  end if;
  if (p_second_start is null) <> (p_second_end is null) then
    raise exception 'Give both the start and end of the second part, or leave both empty' using errcode = '22023';
  end if;
  if p_second_start is not null and (p_second_start <= p_first_end or p_second_start >= p_second_end) then
    raise exception 'The second part must start after the first part ends, and start before it ends' using errcode = '22023';
  end if;
  if coalesce(p_second_end, p_first_end) > time '23:00' then
    raise exception 'A shift must end by 11:00 PM (the last time out is allowed until 11:30 PM)' using errcode = '22023';
  end if;
  if date_trunc('minute', p_first_start) <> p_first_start or date_trunc('minute', p_first_end) <> p_first_end
     or date_trunc('minute', coalesce(p_second_start, time '00:00')) <> coalesce(p_second_start, time '00:00')
     or date_trunc('minute', coalesce(p_second_end, time '00:00')) <> coalesce(p_second_end, time '00:00') then
    raise exception 'Use whole minutes' using errcode = '22023';
  end if;

  v_code := private.attendance_shift_code(p_first_start, p_first_end, p_second_start, p_second_end);
  if v_code is not distinct from p_old_code then
    return v_code;
  end if;
  if exists (select 1 from public.branch_attendance_shift bs where bs.branch_id = p_branch_id and bs.shift_code = v_code) then
    raise exception '% already has the shift %', v_branch, v_code using errcode = '23505';
  end if;

  insert into public.attendance_shift (code, first_start, first_end, second_start, second_end)
  values (v_code, p_first_start, p_first_end, p_second_start, p_second_end)
  on conflict (code) do nothing;

  if p_old_code is null then
    select coalesce(max(bs.sort_order), 0) + 1 into v_sort from public.branch_attendance_shift bs where bs.branch_id = p_branch_id;
    insert into public.branch_attendance_shift (branch_id, shift_code, sort_order) values (p_branch_id, v_code, v_sort);
    perform private.audit('attendance_shift_added', p_branch_id, v_branch, jsonb_build_object('shift', v_code));
  else
    update public.branch_attendance_shift bs
    set shift_code = v_code, updated_at = now()
    where bs.branch_id = p_branch_id and bs.shift_code = p_old_code;
    if not found then
      raise exception '% does not have the shift %', v_branch, p_old_code using errcode = '22023';
    end if;
    update public.employee e set assigned_shift = v_code, updated_at = now()
    where e.branch_id = p_branch_id and e.assigned_shift = p_old_code;
    get diagnostics v_moved = row_count;
    perform private.audit('attendance_shift_changed', p_branch_id, v_branch,
      jsonb_build_object('from', p_old_code, 'to', v_code, 'employees_moved', v_moved));
  end if;
  return v_code;
end;
$$;

-- Super Admin: stop using a shift at a branch. Returns how many employees lost it as their assigned shift.
create function public.sa_remove_branch_shift(p_branch_id uuid, p_code text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch text;
  v_cleared integer := 0;
begin
  perform private.require_super_admin();
  select b.name::text into v_branch from public.branch b where b.id = p_branch_id;
  if v_branch is null then
    raise exception 'Branch not found' using errcode = '22023';
  end if;
  if (select count(*) from public.branch_attendance_shift bs where bs.branch_id = p_branch_id) <= 1 then
    raise exception 'A branch needs at least one shift' using errcode = '22023';
  end if;
  delete from public.branch_attendance_shift bs where bs.branch_id = p_branch_id and bs.shift_code = p_code;
  if not found then
    raise exception '% does not have the shift %', v_branch, p_code using errcode = '22023';
  end if;
  update public.employee e set assigned_shift = null, updated_at = now()
  where e.branch_id = p_branch_id and e.assigned_shift = p_code;
  get diagnostics v_cleared = row_count;
  perform private.audit('attendance_shift_removed', p_branch_id, v_branch,
    jsonb_build_object('shift', p_code, 'employees_cleared', v_cleared));
  return v_cleared;
end;
$$;

-- Super Admin: give other branches the same shifts as this one.
create function public.sa_copy_branch_shifts(p_from_branch_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch text;
  r record;
  v_count integer := 0;
begin
  perform private.require_super_admin();
  select b.name::text into v_branch from public.branch b where b.id = p_from_branch_id;
  if v_branch is null then
    raise exception 'Branch not found' using errcode = '22023';
  end if;
  for r in select b.id from public.branch b where b.id <> p_from_branch_id loop
    update public.employee e set assigned_shift = null, updated_at = now()
    where e.branch_id = r.id and e.assigned_shift is not null
      and not exists (select 1 from public.branch_attendance_shift src
        where src.branch_id = p_from_branch_id and src.shift_code = e.assigned_shift);
    delete from public.branch_attendance_shift bs where bs.branch_id = r.id;
    insert into public.branch_attendance_shift (branch_id, shift_code, sort_order)
    select r.id, src.shift_code, src.sort_order from public.branch_attendance_shift src where src.branch_id = p_from_branch_id;
    v_count := v_count + 1;
  end loop;
  perform private.audit('attendance_shifts_copied', p_from_branch_id, v_branch, jsonb_build_object('branches', v_count));
  return v_count;
end;
$$;

revoke all on function public.attendance_shift_exists(text) from public, anon;
revoke all on function public.attendance_shift_is_single(text) from public, anon;
revoke all on function public.attendance_shift_is_split(text) from public, anon;
revoke all on function public.branch_facial_shift_windows(text, date) from public, anon;
revoke all on function public.branch_facial_attendance_shift_for_time(uuid, timestamp without time zone) from public, anon;
revoke all on function public.list_branch_attendance_shifts(uuid, uuid) from public, anon;
revoke all on function public.list_attendance_shift_times() from public, anon;
revoke all on function public.sa_list_branch_shifts() from public, anon;
revoke all on function public.sa_save_branch_shift(uuid, text, time, time, time, time) from public, anon;
revoke all on function public.sa_remove_branch_shift(uuid, text) from public, anon;
revoke all on function public.sa_copy_branch_shifts(uuid) from public, anon;
grant execute on function public.attendance_shift_exists(text) to authenticated;
grant execute on function public.attendance_shift_is_single(text) to authenticated;
grant execute on function public.attendance_shift_is_split(text) to authenticated;
grant execute on function public.branch_facial_shift_windows(text, date) to authenticated;
grant execute on function public.branch_facial_attendance_shift_for_time(uuid, timestamp without time zone) to authenticated;
grant execute on function public.list_branch_attendance_shifts(uuid, uuid) to authenticated;
grant execute on function public.list_attendance_shift_times() to authenticated;
grant execute on function public.sa_list_branch_shifts() to authenticated;
grant execute on function public.sa_save_branch_shift(uuid, text, time, time, time, time) to authenticated;
grant execute on function public.sa_remove_branch_shift(uuid, text) to authenticated;
grant execute on function public.sa_copy_branch_shifts(uuid) to authenticated;
