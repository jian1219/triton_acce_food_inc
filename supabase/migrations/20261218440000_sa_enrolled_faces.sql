-- Super Admin > Enrolled faces: every enrolled face of every branch with its photo, when, how
-- (phone = TAFI Admin app, tablet = attendance tablet) and by whom.
-- Each face template now remembers the signed-in account that saved it and how. A trigger fills
-- them on every save, so the tablet functions need no change; the phone function says 'phone'.

alter table public.branch_employee_face_template add column if not exists enrolled_via text;
alter table public.branch_employee_face_template add column if not exists enrolled_by_user uuid references auth.users (id) on delete set null;

create or replace function private.face_template_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.embedding is distinct from old.embedding or new.enrolled_at is distinct from old.enrolled_at then
    new.enrolled_via := coalesce(nullif(current_setting('app.face_enrolled_via', true), ''), 'tablet');
    new.enrolled_by_user := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists branch_employee_face_template_stamp on public.branch_employee_face_template;
create trigger branch_employee_face_template_stamp
before insert or update on public.branch_employee_face_template
for each row execute function private.face_template_stamp();

-- The phone (TAFI Admin app) marks its saves.
create or replace function public.enroll_save_face(p_employee_id uuid, p_profile_slot smallint, p_embedding jsonb, p_consent boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.current_app_user(array['super_admin', 'tafi_admin']::public.app_role[]);
  v_employee public.employee;
begin
  if p_consent is distinct from true then
    raise exception 'The employee must agree to face enrollment first' using errcode = '22023';
  end if;
  if p_profile_slot is null or p_profile_slot not in (1, 2) then
    raise exception 'Choose look 1 or look 2' using errcode = '22023';
  end if;
  if jsonb_typeof(p_embedding) is distinct from 'array'
     or jsonb_array_length(p_embedding) < 16 or jsonb_array_length(p_embedding) > 2048
     or exists (select 1 from jsonb_array_elements(p_embedding) as el(v) where jsonb_typeof(el.v) <> 'number') then
    raise exception 'A valid face template is required' using errcode = '22023';
  end if;

  select * into v_employee from public.employee where id = p_employee_id and employment_status = 'active';
  if not found then
    raise exception 'Active employee was not found' using errcode = '22023';
  end if;

  perform set_config('app.face_enrolled_via', 'phone', true);
  insert into public.branch_employee_face_template (
    branch_id, employee_id, profile_slot, embedding, consented_at, consented_by_tafi_admin_id, enrolled_at
  )
  values (
    v_employee.branch_id, v_employee.id, p_profile_slot, p_embedding, now(),
    case when v_user.role = 'tafi_admin' then (select a.id from public.tafi_admin a where a.id = v_user.profile_id) end,
    now()
  )
  on conflict (branch_id, employee_id, profile_slot) do update
  set embedding = excluded.embedding,
    consented_at = now(),
    consented_by_branch_admin_id = null,
    consented_by_tafi_admin_id = excluded.consented_by_tafi_admin_id,
    enrolled_at = now();
  perform set_config('app.face_enrolled_via', '', true);

  perform private.audit('face_enrolled_by_phone', v_employee.id, v_employee.name::text,
    jsonb_build_object('employee_code', v_employee.employee_code, 'look', p_profile_slot, 'by', v_user.email));
  return true;
end;
$$;

-- Super Admin: enrolled faces (one row per look), all branches or one.
create or replace function public.sa_list_enrolled_faces(p_branch_id uuid default null)
returns table (
  employee_id uuid, employee_code text, employee_name text, employee_position text,
  branch_id uuid, branch_name text, profile_slot smallint, enrolled_at timestamptz,
  enrolled_via text, enrolled_by text, approved_by text, photo text,
  learned_days integer, learned_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select e.id, e.employee_code::text, e.name::text, e.position::text,
    b.id, b.name::text, t.profile_slot, t.enrolled_at,
    t.enrolled_via,
    (select u.full_name || ' (' || case u.role::text when 'tafi_admin' then 'TAFI Admin' when 'super_admin' then 'Super Admin' when 'branch_admin' then 'Branch Admin' when 'attendance_device' then 'attendance tablet' else replace(u.role::text, '_', ' ') end || ')' from public.app_user u where u.auth_user_id = t.enrolled_by_user),
    coalesce(
      (select ba.name::text || ' (Branch Admin)' from public.branch_admin ba where ba.id = t.consented_by_branch_admin_id),
      (select ta.name::text || ' (TAFI Admin)' from public.tafi_admin ta where ta.id = t.consented_by_tafi_admin_id)),
    (select 'data:' || ph.content_type || ';base64,' || translate(encode(ph.image_data, 'base64'), E'\n', '')
      from public.branch_employee_face_photo ph
      where ph.branch_id = t.branch_id and ph.employee_id = t.employee_id and ph.profile_slot = t.profile_slot),
    l.sample_days, l.updated_at
  from public.branch_employee_face_template t
  join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id
  join public.branch b on b.id = t.branch_id
  left join public.branch_employee_face_learned l on l.branch_id = t.branch_id and l.employee_id = t.employee_id
  where e.employment_status = 'active' and (p_branch_id is null or t.branch_id = p_branch_id)
  order by b.name, e.name, t.profile_slot;
end;
$$;

revoke all on function public.sa_list_enrolled_faces(uuid) from public, anon;
grant execute on function public.sa_list_enrolled_faces(uuid) to authenticated;
revoke all on function private.face_template_stamp() from public, anon, authenticated;
