-- Watermarked camera photos from the phone apps (Employee, Branch Admin, Store Manager, TAFI Admin).
-- The phone burns "TAFI · date time · location" into the picture, shrinks it and makes a small
-- thumbnail, then saves it here. The time and place the phone reported are also kept as columns.
--
-- Who sees what: everyone sees their own photos; a Branch Admin or Store Manager also sees the
-- photos taken by accounts of their branch; the TAFI Admin and Owner see every photo.

create table if not exists public.app_camera_photo (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid references auth.users (id) on delete set null,
  uploader_role public.app_role not null,
  uploader_name text not null,
  branch_id uuid references public.branch (id) on delete set null,
  taken_at timestamptz not null,
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  location_label text,
  content_type text not null default 'image/jpeg',
  image_data bytea not null,
  thumb_data bytea not null,
  uploaded_at timestamptz not null default now(),
  constraint app_camera_photo_image_size check (octet_length(image_data) between 1 and 10485760),
  constraint app_camera_photo_thumb_size check (octet_length(thumb_data) between 1 and 524288),
  constraint app_camera_photo_type check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  constraint app_camera_photo_latitude check (latitude is null or latitude between -90 and 90),
  constraint app_camera_photo_longitude check (longitude is null or longitude between -180 and 180),
  constraint app_camera_photo_label_length check (location_label is null or length(location_label) <= 300)
);
alter table public.app_camera_photo enable row level security;
create index if not exists app_camera_photo_user_idx on public.app_camera_photo (auth_user_id, taken_at desc);
create index if not exists app_camera_photo_branch_idx on public.app_camera_photo (branch_id, taken_at desc);
create index if not exists app_camera_photo_taken_idx on public.app_camera_photo (taken_at desc);

-- Can this account see the photo?
create or replace function private.camera_photo_visible(p_user public.app_user, p_photo public.app_camera_photo)
returns boolean
language sql stable security definer set search_path to ''
as $$
  select p_photo.auth_user_id = p_user.auth_user_id
    or p_user.role in ('tafi_admin', 'owner')
    or (p_user.role in ('branch_admin', 'store_manager') and p_photo.branch_id = p_user.branch_id);
$$;
revoke all on function private.camera_photo_visible(public.app_user, public.app_camera_photo) from public, anon, authenticated;

create or replace function public.app_upload_camera_photo(
  p_taken_at timestamptz, p_latitude double precision, p_longitude double precision,
  p_accuracy_m double precision, p_location_label text, p_file_base64 text, p_thumb_base64 text
) returns uuid
language plpgsql security definer set search_path to '' set statement_timeout to '60s'
as $$
declare
  v_user public.app_user;
  v_id uuid;
begin
  v_user := private.current_app_user(array['employee', 'branch_admin', 'store_manager', 'tafi_admin']::public.app_role[]);
  if p_taken_at is null or p_taken_at > now() + interval '10 minutes' or p_taken_at < now() - interval '7 days' then
    raise exception 'The photo time is not valid. Check the phone''s date and time.' using errcode = '22023';
  end if;
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'The photo location is incomplete' using errcode = '22023';
  end if;
  if coalesce(length(p_file_base64), 0) = 0 or length(p_file_base64) > 13981016 then
    raise exception 'Each photo must be no larger than 10 MB' using errcode = '22023';
  end if;
  if coalesce(length(p_thumb_base64), 0) = 0 or length(p_thumb_base64) > 699052 then
    raise exception 'The photo preview is missing or too large' using errcode = '22023';
  end if;

  insert into public.app_camera_photo (
    auth_user_id, uploader_role, uploader_name, branch_id, taken_at, latitude, longitude, accuracy_m,
    location_label, image_data, thumb_data
  ) values (
    v_user.auth_user_id, v_user.role, v_user.full_name, v_user.branch_id, p_taken_at, p_latitude, p_longitude,
    case when p_accuracy_m >= 0 then p_accuracy_m end,
    left(nullif(trim(p_location_label), ''), 300),
    decode(p_file_base64, 'base64'), decode(p_thumb_base64, 'base64')
  ) returning id into v_id;
  return v_id;
end;
$$;

-- Newest first, with thumbnails. p_scope: 'mine' or 'all' (everything this account may see).
create or replace function public.app_list_camera_photos(
  p_scope text default 'mine', p_before timestamptz default null, p_limit integer default 30
) returns table(
  photo_id uuid, taken_at timestamptz, uploaded_at timestamptz, uploader_name text, uploader_role text,
  branch_name text, latitude double precision, longitude double precision, accuracy_m double precision,
  location_label text, is_mine boolean, can_delete boolean, thumb_base64 text
)
language plpgsql stable security definer set search_path to ''
as $$
declare
  v_user public.app_user;
begin
  v_user := private.current_app_user(array['employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner']::public.app_role[]);
  return query
  select p.id, p.taken_at, p.uploaded_at, p.uploader_name, p.uploader_role::text, b.name::text,
    p.latitude, p.longitude, p.accuracy_m, p.location_label,
    p.auth_user_id = v_user.auth_user_id,
    p.auth_user_id = v_user.auth_user_id and p.uploaded_at > now() - interval '24 hours',
    replace(encode(p.thumb_data, 'base64'), E'\n', '')
  from public.app_camera_photo as p
  left join public.branch as b on b.id = p.branch_id
  where (case when p_scope = 'all' then private.camera_photo_visible(v_user, p) else p.auth_user_id = v_user.auth_user_id end)
    and (p_before is null or p.taken_at < p_before)
  order by p.taken_at desc, p.id
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
end;
$$;

create or replace function public.app_get_camera_photo(p_photo_id uuid)
returns table(photo_id uuid, taken_at timestamptz, content_type text, file_base64 text)
language plpgsql stable security definer set search_path to ''
as $$
declare
  v_user public.app_user;
  v_photo public.app_camera_photo;
begin
  v_user := private.current_app_user(array['employee', 'branch_admin', 'store_manager', 'tafi_admin', 'owner']::public.app_role[]);
  select * into v_photo from public.app_camera_photo where id = p_photo_id;
  if not found or not private.camera_photo_visible(v_user, v_photo) then
    raise exception 'Photo not found' using errcode = 'P0002';
  end if;
  return query select v_photo.id, v_photo.taken_at, v_photo.content_type, replace(encode(v_photo.image_data, 'base64'), E'\n', '');
end;
$$;

-- A wrong photo can be removed by the person who took it within 24 hours; after that it is a record.
create or replace function public.app_delete_camera_photo(p_photo_id uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  v_user public.app_user;
begin
  v_user := private.current_app_user(array['employee', 'branch_admin', 'store_manager', 'tafi_admin']::public.app_role[]);
  delete from public.app_camera_photo as p
  where p.id = p_photo_id and p.auth_user_id = v_user.auth_user_id and p.uploaded_at > now() - interval '24 hours';
  if not found then
    raise exception 'This photo can no longer be removed (only your own, within 24 hours of taking it)' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.app_upload_camera_photo(timestamptz, double precision, double precision, double precision, text, text, text) from public, anon;
revoke all on function public.app_list_camera_photos(text, timestamptz, integer) from public, anon;
revoke all on function public.app_get_camera_photo(uuid) from public, anon;
revoke all on function public.app_delete_camera_photo(uuid) from public, anon;
grant execute on function public.app_upload_camera_photo(timestamptz, double precision, double precision, double precision, text, text, text) to authenticated;
grant execute on function public.app_list_camera_photos(text, timestamptz, integer) to authenticated;
grant execute on function public.app_get_camera_photo(uuid) to authenticated;
grant execute on function public.app_delete_camera_photo(uuid) to authenticated;

-- Other phones see new photos without refreshing.
drop trigger if exists app_camera_photo_live_update on public.app_camera_photo;
create trigger app_camera_photo_live_update
  after insert or update or delete on public.app_camera_photo
  for each statement execute function private.broadcast_table_change();
