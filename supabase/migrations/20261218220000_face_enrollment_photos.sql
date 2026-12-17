-- A photo of the employee taken at face enrollment, like the face photo on a HIKVISION terminal.
--
-- * Enrollment works as before (live camera, guided poses -> face template). Right after the
--   template is saved, the tablet takes one clear photo of the employee looking straight at it.
-- * One photo per employee per look (1 or 2); enrolling that look again replaces it.
-- * Accepted only within 5 minutes after that look's template was saved on the same branch tablet.
-- * Only the Super Admin can see the photos (Control Center -> Remote face enrollment).
-- * Recognition still uses the face template only; the photo is for people to check who is enrolled.

create table if not exists public.branch_employee_face_photo (
  branch_id uuid not null references public.branch(id) on delete cascade,
  employee_id uuid not null references public.employee(id) on delete cascade,
  profile_slot smallint not null check (profile_slot in (1, 2)),
  content_type text not null default 'image/jpeg',
  image_data bytea not null,
  captured_at timestamptz not null default now(),
  primary key (branch_id, employee_id, profile_slot)
);

alter table public.branch_employee_face_photo enable row level security;
revoke all on table public.branch_employee_face_photo from public, anon, authenticated;

create or replace function public.attendance_tablet_save_face_photo(
  p_session_token uuid, p_employee_code text, p_profile_slot smallint, p_photo_base64 text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_employee_id uuid;
  v_image bytea;
begin
  if p_profile_slot is null or p_profile_slot not in (1, 2) then
    raise exception 'Choose look 1 or look 2' using errcode = '22023';
  end if;

  select e.id into v_employee_id from public.employee e
  where e.branch_id = v_branch_id and e.employee_code = trim(p_employee_code);
  if v_employee_id is null then return false; end if;

  -- Only right after this look was enrolled on this branch.
  if not exists (
    select 1 from public.branch_employee_face_template t
    where t.branch_id = v_branch_id and t.employee_id = v_employee_id
      and t.profile_slot = p_profile_slot
      and t.enrolled_at > now() - interval '5 minutes'
  ) then
    return false;
  end if;

  begin
    v_image := decode(regexp_replace(coalesce(p_photo_base64, ''), '^data:image/[a-z]+;base64,', ''), 'base64');
  exception when others then
    raise exception 'The enrollment photo is not a valid image' using errcode = '22023';
  end;
  if length(v_image) < 500 or length(v_image) > 400000 then
    raise exception 'The enrollment photo must be between 0.5 KB and 400 KB' using errcode = '22023';
  end if;
  if substring(v_image from 1 for 3) <> '\xffd8ff'::bytea then
    raise exception 'The enrollment photo must be a JPEG image' using errcode = '22023';
  end if;

  insert into public.branch_employee_face_photo (branch_id, employee_id, profile_slot, image_data)
  values (v_branch_id, v_employee_id, p_profile_slot, v_image)
  on conflict (branch_id, employee_id, profile_slot) do update
  set image_data = excluded.image_data,
    content_type = excluded.content_type,
    captured_at = now();
  return true;
end;
$$;

insert into private.device_scope_rpc (scope, rpc_name)
values ('attendance', 'attendance_tablet_save_face_photo')
on conflict do nothing;

revoke all on function public.attendance_tablet_save_face_photo(uuid, text, smallint, text) from public, anon;
grant execute on function public.attendance_tablet_save_face_photo(uuid, text, smallint, text) to authenticated;

-- Super Admin list now includes the enrollment photo of each look (only while that look is enrolled).
drop function if exists public.sa_list_face_enrollment(uuid);
create function public.sa_list_face_enrollment(p_branch_id uuid)
returns table (
  employee_code text, employee_name text, employee_position text, profile_count integer,
  photo_1 text, photo_1_at timestamptz, photo_2 text, photo_2_at timestamptz
)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  perform private.require_super_admin();
  return query
  select e.employee_code, e.name::text, e.position::text,
    (select count(*)::integer from public.branch_employee_face_template t
      where t.employee_id = e.id and t.branch_id = e.branch_id),
    p1.photo, p1.captured_at, p2.photo, p2.captured_at
  from public.employee as e
  left join lateral (
    select 'data:' || ph.content_type || ';base64,' || translate(encode(ph.image_data, 'base64'), E'\n', '') as photo, ph.captured_at
    from public.branch_employee_face_photo ph
    join public.branch_employee_face_template t
      on t.branch_id = ph.branch_id and t.employee_id = ph.employee_id and t.profile_slot = ph.profile_slot
    where ph.branch_id = e.branch_id and ph.employee_id = e.id and ph.profile_slot = 1
  ) as p1 on true
  left join lateral (
    select 'data:' || ph.content_type || ';base64,' || translate(encode(ph.image_data, 'base64'), E'\n', '') as photo, ph.captured_at
    from public.branch_employee_face_photo ph
    join public.branch_employee_face_template t
      on t.branch_id = ph.branch_id and t.employee_id = ph.employee_id and t.profile_slot = ph.profile_slot
    where ph.branch_id = e.branch_id and ph.employee_id = e.id and ph.profile_slot = 2
  ) as p2 on true
  where e.branch_id = p_branch_id
    and e.employment_status = 'active'
  order by e.name, e.employee_code;
end;
$$;

revoke all on function public.sa_list_face_enrollment(uuid) from public, anon;
grant execute on function public.sa_list_face_enrollment(uuid) to authenticated;
