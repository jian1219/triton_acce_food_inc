-- Employee faces in the employee lists (TAFI Admin, Owner, Branch Admin and Store Manager).
-- Each profile photo now keeps a small JPEG thumbnail, made in the browser when the photo is
-- uploaded. The list functions return every thumbnail at once; a photo saved before this change
-- has no thumbnail, so the photo itself is used if it is small (under 200 KB).
-- Saving a photo now also tells open screens to reload (live updates), so a new face shows at once.

alter table public.employee_profile_photo add column if not exists thumb_data bytea;

drop function if exists public.tafi_admin_save_employee_photo(uuid, uuid, text, text);

create function public.tafi_admin_save_employee_photo(
  p_session_token uuid, p_employee_id uuid, p_content_type text, p_photo_base64 text,
  p_thumb_base64 text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_image_data bytea;
  v_thumb bytea;
begin
  if not exists (
    select 1 from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'Invalid or expired TAFI Admin session' using errcode = '28000';
  end if;

  if p_employee_id is null or not exists (
    select 1 from public.employee as employee where employee.id = p_employee_id
  ) then
    raise exception 'Employee was not found';
  end if;
  if p_content_type is null or p_content_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Employee photos must be JPEG, PNG, or WebP images';
  end if;
  if p_photo_base64 is null or length(p_photo_base64) = 0 or length(p_photo_base64) > 2796204 then
    raise exception 'Employee photos must be no larger than 2 MB';
  end if;

  v_image_data := decode(p_photo_base64, 'base64');
  if octet_length(v_image_data) = 0 or octet_length(v_image_data) > 2097152 then
    raise exception 'Employee photos must be no larger than 2 MB';
  end if;

  if p_thumb_base64 is not null and length(p_thumb_base64) > 0 then
    if length(p_thumb_base64) > 200000 then
      raise exception 'The photo thumbnail is too large' using errcode = '22023';
    end if;
    v_thumb := decode(p_thumb_base64, 'base64');
  end if;

  insert into public.employee_profile_photo (employee_id, content_type, image_data, thumb_data, updated_at)
  values (p_employee_id, p_content_type, v_image_data, v_thumb, now())
  on conflict (employee_id) do update
  set content_type = excluded.content_type,
    image_data = excluded.image_data,
    thumb_data = excluded.thumb_data,
    updated_at = now();

  return true;
end;
$$;

-- The face to show in a list: the thumbnail, or a small enough original.
create or replace function private.employee_photo_thumb(p public.employee_profile_photo)
returns table (content_type text, thumb_base64 text)
language sql
stable
set search_path = ''
as $$
  select case when p.thumb_data is not null then 'image/jpeg' else p.content_type end,
         replace(encode(coalesce(p.thumb_data, p.image_data), 'base64'), E'\n', '')
  where p.thumb_data is not null or octet_length(p.image_data) <= 204800;
$$;

-- TAFI Admin: faces of all employees (or the given ones).
create or replace function public.tafi_admin_list_employee_photo_thumbs(p_session_token uuid, p_employee_ids uuid[] default null)
returns table (employee_id uuid, content_type text, thumb_base64 text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'Invalid or expired TAFI Admin session' using errcode = '28000';
  end if;

  return query
  select photo.employee_id, thumb.content_type, thumb.thumb_base64, photo.updated_at
  from public.employee_profile_photo as photo
  cross join lateral private.employee_photo_thumb(photo) as thumb
  where p_employee_ids is null or photo.employee_id = any (p_employee_ids);
end;
$$;

-- Owner (guest) view: same as TAFI Admin, read only.
create or replace function public.guest_list_employee_photo_thumbs(p_session_token uuid, p_employee_ids uuid[] default null)
returns table (employee_id uuid, content_type text, thumb_base64 text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.guest_session as guest_session
    where guest_session.session_token = p_session_token
      and guest_session.expires_at > now()
  ) then
    raise exception 'Invalid or expired Guest session' using errcode = '28000';
  end if;

  return query
  select photo.employee_id, thumb.content_type, thumb.thumb_base64, photo.updated_at
  from public.employee_profile_photo as photo
  cross join lateral private.employee_photo_thumb(photo) as thumb
  where p_employee_ids is null or photo.employee_id = any (p_employee_ids);
end;
$$;

-- Branch Admin / Store Manager: faces of the branch's employees, by employee code.
create or replace function public.branch_admin_list_employee_photo_thumbs(p_session_token uuid)
returns table (employee_code text, content_type text, thumb_base64 text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select ba.branch_id into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as ba on ba.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();

  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  return query
  select employee.employee_code::text, thumb.content_type, thumb.thumb_base64, photo.updated_at
  from public.employee as employee
  join public.employee_profile_photo as photo on photo.employee_id = employee.id
  cross join lateral private.employee_photo_thumb(photo) as thumb
  where employee.branch_id = v_branch_id;
end;
$$;

revoke all on function public.tafi_admin_save_employee_photo(uuid, uuid, text, text, text) from public, anon;
revoke all on function public.tafi_admin_list_employee_photo_thumbs(uuid, uuid[]) from public, anon;
revoke all on function public.guest_list_employee_photo_thumbs(uuid, uuid[]) from public, anon;
revoke all on function public.branch_admin_list_employee_photo_thumbs(uuid) from public, anon;
grant execute on function public.tafi_admin_save_employee_photo(uuid, uuid, text, text, text) to authenticated;
grant execute on function public.tafi_admin_list_employee_photo_thumbs(uuid, uuid[]) to authenticated;
grant execute on function public.guest_list_employee_photo_thumbs(uuid, uuid[]) to authenticated;
grant execute on function public.branch_admin_list_employee_photo_thumbs(uuid) to authenticated;
revoke all on function private.employee_photo_thumb(public.employee_profile_photo) from public, anon, authenticated;

drop trigger if exists employee_profile_photo_live_update on public.employee_profile_photo;
create trigger employee_profile_photo_live_update
after insert or update or delete on public.employee_profile_photo
for each statement execute function private.broadcast_table_change();

-- Store Managers sign in with a store_manager-scope session: allow the faces list there too.
insert into private.device_scope_rpc (scope, rpc_name)
select 'store_manager', 'branch_admin_list_employee_photo_thumbs'
where not exists (
  select 1 from private.device_scope_rpc
  where scope = 'store_manager' and rpc_name = 'branch_admin_list_employee_photo_thumbs'
);
