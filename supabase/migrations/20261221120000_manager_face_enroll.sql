-- Face enrollment from the Branch Admin and Store Manager phone apps. The Super Admin turns it on
-- per branch (Super Admin > Manager face enrollment). While it is on, that branch's Branch Admins and
-- Store Managers can enroll and check faces of their own branch's employees, with the same screens
-- and face model as the TAFI Admin app (20261218420000_face_enroll_app). Turning it off stops them
-- at once: every enroll_* function checks the setting on each call.

create table if not exists public.manager_face_enroll_setting (
  branch_id uuid primary key references public.branch (id) on delete cascade,
  enabled boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.manager_face_enroll_setting enable row level security;
revoke all on public.manager_face_enroll_setting from public, anon, authenticated;

-- The apps hide the enroll screen as soon as the Super Admin turns it off.
drop trigger if exists manager_face_enroll_setting_live_update on public.manager_face_enroll_setting;
create trigger manager_face_enroll_setting_live_update
after insert or update or delete on public.manager_face_enroll_setting
for each statement execute function private.broadcast_table_change();

-- Who may enroll for a branch: Super Admin and TAFI Admin for any branch; a Branch Admin or Store
-- Manager only for their own branch, and only while it is turned on there.
create or replace function private.enroll_access(p_branch_id uuid)
returns public.app_user
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.current_app_user(
    array['super_admin', 'tafi_admin', 'branch_admin', 'store_manager']::public.app_role[]);
begin
  if v_user.role in ('branch_admin', 'store_manager') then
    if p_branch_id is null or v_user.branch_id is distinct from p_branch_id then
      raise exception 'You can only enroll faces in your own branch' using errcode = '42501';
    end if;
    if not exists (select 1 from public.manager_face_enroll_setting s where s.branch_id = p_branch_id and s.enabled) then
      raise exception 'Face enrollment is turned off for your branch. Ask the Super Admin.' using errcode = '42501';
    end if;
  end if;
  return v_user;
end;
$$;
revoke all on function private.enroll_access(uuid) from public, anon, authenticated;

-- Branch Admin / Store Manager app: is enrollment on for my branch?
create or replace function public.manager_face_enroll_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.current_app_user(array['branch_admin', 'store_manager']::public.app_role[]);
begin
  return jsonb_build_object(
    'enabled', exists (select 1 from public.manager_face_enroll_setting s where s.branch_id = v_user.branch_id and s.enabled),
    'branch_id', v_user.branch_id,
    'branch_name', (select b.name from public.branch b where b.id = v_user.branch_id));
end;
$$;

-- Super Admin: every branch and whether its managers may enroll faces.
create or replace function public.sa_list_manager_face_enroll()
returns table (branch_id uuid, branch_name text, enabled boolean, updated_at timestamptz, employees integer, enrolled integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select b.id, b.name::text, coalesce(s.enabled, false), s.updated_at,
    (select count(*)::integer from public.employee e where e.branch_id = b.id and e.employment_status = 'active'),
    (select count(distinct t.employee_id)::integer from public.branch_employee_face_template t
      join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id
      where t.branch_id = b.id and e.employment_status = 'active')
  from public.branch b
  left join public.manager_face_enroll_setting s on s.branch_id = b.id
  order by b.name;
end;
$$;

create or replace function public.sa_save_manager_face_enroll(p_branch_ids uuid[], p_enabled boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch record;
  v_count integer := 0;
begin
  perform private.require_super_admin();
  if p_branch_ids is null or cardinality(p_branch_ids) = 0 then
    raise exception 'Choose at least one branch' using errcode = '22023';
  end if;
  for v_branch in select b.id, b.name::text as name from public.branch b where b.id = any (p_branch_ids) loop
    insert into public.manager_face_enroll_setting (branch_id, enabled, updated_by, updated_at)
    values (v_branch.id, coalesce(p_enabled, false), auth.uid(), now())
    on conflict (branch_id) do update
    set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
    perform private.audit('manager_face_enroll_set', v_branch.id, v_branch.name,
      jsonb_build_object('enabled', coalesce(p_enabled, false)));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Branches: all of them for Super Admin / TAFI Admin; a manager sees only their own, when it is on.
create or replace function public.enroll_list_branches()
returns table (branch_id uuid, branch_name text, employees integer, enrolled integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.current_app_user(
    array['super_admin', 'tafi_admin', 'branch_admin', 'store_manager']::public.app_role[]);
begin
  return query
  select b.id, b.name::text,
    (select count(*)::integer from public.employee e where e.branch_id = b.id and e.employment_status = 'active'),
    (select count(distinct t.employee_id)::integer from public.branch_employee_face_template t
      join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id
      where t.branch_id = b.id and e.employment_status = 'active')
  from public.branch as b
  where v_user.role in ('super_admin', 'tafi_admin')
    or (b.id = v_user.branch_id
      and exists (select 1 from public.manager_face_enroll_setting s where s.branch_id = b.id and s.enabled))
  order by b.name;
end;
$$;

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
  perform private.enroll_access(p_branch_id);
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

create or replace function public.enroll_face_templates(p_branch_id uuid)
returns table (employee_code text, embedding jsonb, source text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.enroll_access(p_branch_id);
  return query
  select e.employee_code::text, t.embedding, ('look_' || t.profile_slot)::text
  from public.branch_employee_face_template t
  join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id
  where t.branch_id = p_branch_id and e.employment_status = 'active'
  union all
  select e.employee_code::text, l.embedding, 'learned'::text
  from public.branch_employee_face_learned l
  join public.employee e on e.id = l.employee_id and e.branch_id = l.branch_id
  where l.branch_id = p_branch_id and e.employment_status = 'active'
    and exists (select 1 from public.branch_employee_face_template t where t.employee_id = l.employee_id and t.branch_id = l.branch_id);
end;
$$;

create or replace function public.enroll_save_face(p_employee_id uuid, p_profile_slot smallint, p_embedding jsonb, p_consent boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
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
  v_user := private.enroll_access(v_employee.branch_id);

  perform set_config('app.face_enrolled_via', 'phone', true);
  insert into public.branch_employee_face_template (
    branch_id, employee_id, profile_slot, embedding, consented_at,
    consented_by_branch_admin_id, consented_by_tafi_admin_id, enrolled_at
  )
  values (
    v_employee.branch_id, v_employee.id, p_profile_slot, p_embedding, now(),
    case when v_user.role = 'branch_admin' then (select a.id from public.branch_admin a where a.id = v_user.profile_id) end,
    case when v_user.role = 'tafi_admin' then (select a.id from public.tafi_admin a where a.id = v_user.profile_id) end,
    now()
  )
  on conflict (branch_id, employee_id, profile_slot) do update
  set embedding = excluded.embedding,
    consented_at = now(),
    consented_by_branch_admin_id = excluded.consented_by_branch_admin_id,
    consented_by_tafi_admin_id = excluded.consented_by_tafi_admin_id,
    enrolled_at = now();
  perform set_config('app.face_enrolled_via', '', true);

  perform private.audit('face_enrolled_by_phone', v_employee.id, v_employee.name::text,
    jsonb_build_object('employee_code', v_employee.employee_code, 'look', p_profile_slot, 'by', v_user.email, 'role', v_user.role));
  return true;
end;
$$;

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
  if p_profile_slot is null or p_profile_slot not in (1, 2) then
    raise exception 'Choose look 1 or look 2' using errcode = '22023';
  end if;
  select * into v_employee from public.employee where id = p_employee_id;
  if not found then return false; end if;
  perform private.enroll_access(v_employee.branch_id);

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

revoke all on function public.manager_face_enroll_status() from public, anon;
revoke all on function public.sa_list_manager_face_enroll() from public, anon;
revoke all on function public.sa_save_manager_face_enroll(uuid[], boolean) from public, anon;
grant execute on function public.manager_face_enroll_status() to authenticated;
grant execute on function public.sa_list_manager_face_enroll() to authenticated;
grant execute on function public.sa_save_manager_face_enroll(uuid[], boolean) to authenticated;
