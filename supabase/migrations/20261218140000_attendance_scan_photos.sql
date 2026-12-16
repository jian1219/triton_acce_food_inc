-- A small photo of the employee at every face scan (time in / time out), as proof of who
-- scanned. Only the Super Admin can see them (Control Center -> Attendance scans).
--
-- * The tablet takes one small JPEG (about 240 x 320, ~10-20 KB) at the moment of the scan and
--   attaches it to the punch it just recorded (within 3 minutes, one photo per punch).
-- * Photos are kept for 60 days, then deleted automatically.
-- * The face templates used for recognition are separate and are not made from these photos.

create table public.branch_facial_punch_photo (
  punch_id bigint primary key references public.branch_facial_attendance_punch(id) on delete cascade,
  branch_id uuid not null references public.branch(id) on delete cascade,
  employee_id uuid not null references public.employee(id) on delete cascade,
  content_type text not null default 'image/jpeg',
  image_data bytea not null,
  similarity numeric(5, 3),
  captured_at timestamptz not null default now()
);
create index branch_facial_punch_photo_captured_idx on public.branch_facial_punch_photo (captured_at);

alter table public.branch_facial_punch_photo enable row level security;
revoke all on table public.branch_facial_punch_photo from public, anon, authenticated;

-- Attach the scan photo to the punch the tablet just recorded for this employee.
create function public.attendance_tablet_save_punch_photo(
  p_session_token uuid, p_employee_code text, p_photo_base64 text, p_similarity numeric default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_employee_id uuid;
  v_punch_id bigint;
  v_image bytea;
begin
  select e.id into v_employee_id from public.employee e
  where e.branch_id = v_branch_id and e.employee_code = trim(p_employee_code);
  if v_employee_id is null then return false; end if;

  begin
    v_image := decode(regexp_replace(coalesce(p_photo_base64, ''), '^data:image/[a-z]+;base64,', ''), 'base64');
  exception when others then
    raise exception 'The scan photo is not a valid image' using errcode = '22023';
  end;
  if length(v_image) < 500 or length(v_image) > 200000 then
    raise exception 'The scan photo must be between 0.5 KB and 200 KB' using errcode = '22023';
  end if;
  -- JPEG files start with FF D8 FF
  if substring(v_image from 1 for 3) <> '\xffd8ff'::bytea then
    raise exception 'The scan photo must be a JPEG image' using errcode = '22023';
  end if;

  select p.id into v_punch_id
  from public.branch_facial_attendance_punch p
  where p.branch_id = v_branch_id and p.employee_id = v_employee_id
    and p.recorded_at > now() - interval '3 minutes'
    and not exists (select 1 from public.branch_facial_punch_photo ph where ph.punch_id = p.id)
  order by p.recorded_at desc
  limit 1;
  if v_punch_id is null then return false; end if;

  insert into public.branch_facial_punch_photo (punch_id, branch_id, employee_id, image_data, similarity)
  values (v_punch_id, v_branch_id, v_employee_id, v_image, p_similarity);

  -- 60-day retention
  delete from public.branch_facial_punch_photo where captured_at < now() - interval '60 days';
  return true;
end;
$$;

-- Super Admin: every face scan of a day (optionally one branch), with its photo.
create function public.sa_list_attendance_scans(p_date date, p_branch_id uuid default null)
returns table (
  punch_id bigint, branch_id uuid, branch_name text, employee_code text, employee_name text,
  employee_position text, punch_number smallint, shift_block smallint, punch_type text,
  recorded_at timestamptz, photo text, similarity numeric
)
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
    ph.similarity
  from public.branch_facial_attendance_punch p
  join public.employee e on e.id = p.employee_id
  join public.branch b on b.id = p.branch_id
  left join public.branch_facial_punch_photo ph on ph.punch_id = p.id
  where p.attendance_date = p_date
    and (p_branch_id is null or p.branch_id = p_branch_id)
  order by b.name, e.name, p.punch_number;
end;
$$;

insert into private.device_scope_rpc (scope, rpc_name) values ('attendance', 'attendance_tablet_save_punch_photo');

revoke all on function public.attendance_tablet_save_punch_photo(uuid, text, text, numeric) from public, anon;
revoke all on function public.sa_list_attendance_scans(date, uuid) from public, anon;
grant execute on function public.attendance_tablet_save_punch_photo(uuid, text, text, numeric) to authenticated;
grant execute on function public.sa_list_attendance_scans(date, uuid) to authenticated;
