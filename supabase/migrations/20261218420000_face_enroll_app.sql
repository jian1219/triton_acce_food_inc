-- Face Enroll phone app (/enroll): a Super Admin or TAFI Admin enrolls employees' faces for any
-- branch from a phone. The face template is the same kind the attendance tablet makes (same face
-- model in the browser), saved into branch_employee_face_template for the employee's branch, so
-- that branch's tablet uses it. The tablet now also reloads faces the moment one changes (live
-- update on branch_employee_face_template) instead of waiting for its 2-minute refresh.

-- Branches with how many active employees have a face enrolled.
create or replace function public.enroll_list_branches()
returns table (branch_id uuid, branch_name text, employees integer, enrolled integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.current_app_user(array['super_admin', 'tafi_admin']::public.app_role[]);
  return query
  select b.id, b.name::text,
    (select count(*)::integer from public.employee e where e.branch_id = b.id and e.employment_status = 'active'),
    (select count(distinct t.employee_id)::integer from public.branch_employee_face_template t
      join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id
      where t.branch_id = b.id and e.employment_status = 'active')
  from public.branch as b
  order by b.name;
end;
$$;

-- A branch's active employees with their enrolled looks and the look-1 enrollment photo.
create or replace function public.enroll_list_employees(p_branch_id uuid)
returns table (
  employee_id uuid, employee_code text, employee_name text, employee_position text,
  look_1_at timestamptz, look_2_at timestamptz, photo text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.current_app_user(array['super_admin', 'tafi_admin']::public.app_role[]);
  return query
  select e.id, e.employee_code::text, e.name::text, e.position::text,
    (select t.enrolled_at from public.branch_employee_face_template t
      where t.branch_id = e.branch_id and t.employee_id = e.id and t.profile_slot = 1),
    (select t.enrolled_at from public.branch_employee_face_template t
      where t.branch_id = e.branch_id and t.employee_id = e.id and t.profile_slot = 2),
    (select 'data:' || ph.content_type || ';base64,' || translate(encode(ph.image_data, 'base64'), E'\n', '')
      from public.branch_employee_face_photo ph
      join public.branch_employee_face_template t
        on t.branch_id = ph.branch_id and t.employee_id = ph.employee_id and t.profile_slot = ph.profile_slot
      where ph.branch_id = e.branch_id and ph.employee_id = e.id
      order by ph.profile_slot limit 1)
  from public.employee as e
  where e.branch_id = p_branch_id and e.employment_status = 'active'
  order by e.name, e.employee_code;
end;
$$;

-- Saves a look (1 = everyday, 2 = second look) for an active employee, in the employee's branch.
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

  perform private.audit('face_enrolled_by_phone', v_employee.id, v_employee.name::text,
    jsonb_build_object('employee_code', v_employee.employee_code, 'look', p_profile_slot, 'by', v_user.email));
  return true;
end;
$$;

-- The clear photo taken right after a look is enrolled (shown in Super Admin > Remote enrollment).
create or replace function public.enroll_save_face_photo(p_employee_id uuid, p_profile_slot smallint, p_photo_base64 text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employee;
  v_image bytea;
begin
  perform private.current_app_user(array['super_admin', 'tafi_admin']::public.app_role[]);
  if p_profile_slot is null or p_profile_slot not in (1, 2) then
    raise exception 'Choose look 1 or look 2' using errcode = '22023';
  end if;
  select * into v_employee from public.employee where id = p_employee_id;
  if not found then return false; end if;

  -- Only right after this look was enrolled.
  if not exists (
    select 1 from public.branch_employee_face_template t
    where t.branch_id = v_employee.branch_id and t.employee_id = v_employee.id
      and t.profile_slot = p_profile_slot and t.enrolled_at > now() - interval '5 minutes'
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
  values (v_employee.branch_id, v_employee.id, p_profile_slot, v_image)
  on conflict (branch_id, employee_id, profile_slot) do update
  set image_data = excluded.image_data,
    content_type = excluded.content_type,
    captured_at = now();
  return true;
end;
$$;

revoke all on function public.enroll_list_branches() from public, anon;
revoke all on function public.enroll_list_employees(uuid) from public, anon;
revoke all on function public.enroll_save_face(uuid, smallint, jsonb, boolean) from public, anon;
revoke all on function public.enroll_save_face_photo(uuid, smallint, text) from public, anon;
grant execute on function public.enroll_list_branches() to authenticated;
grant execute on function public.enroll_list_employees(uuid) to authenticated;
grant execute on function public.enroll_save_face(uuid, smallint, jsonb, boolean) to authenticated;
grant execute on function public.enroll_save_face_photo(uuid, smallint, text) to authenticated;

-- Tablets reload their faces as soon as one is enrolled, changed or removed.
drop trigger if exists branch_employee_face_template_live_update on public.branch_employee_face_template;
create trigger branch_employee_face_template_live_update
after insert or update or delete on public.branch_employee_face_template
for each statement execute function private.broadcast_table_change();
