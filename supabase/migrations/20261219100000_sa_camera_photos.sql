-- Super Admin > Camera photos: every watermarked photo taken with the phone apps
-- (see 20261219090000_watermark_camera_photos), filtered by branch, person and date.
-- The Super Admin can open and delete any photo; a delete is written to the audit log.

create or replace function public.sa_list_camera_photos(
  p_branch_id uuid default null, p_date_from date default null, p_date_to date default null,
  p_before timestamptz default null, p_limit integer default 60
) returns table(
  photo_id uuid, taken_at timestamptz, uploaded_at timestamptz, uploader_name text, uploader_role text,
  branch_id uuid, branch_name text, latitude double precision, longitude double precision,
  accuracy_m double precision, location_label text, thumb_base64 text
)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.current_app_user(array['super_admin']::public.app_role[]);
  return query
  select p.id, p.taken_at, p.uploaded_at, p.uploader_name, p.uploader_role::text, p.branch_id, b.name::text,
    p.latitude, p.longitude, p.accuracy_m, p.location_label,
    replace(encode(p.thumb_data, 'base64'), E'\n', '')
  from public.app_camera_photo as p
  left join public.branch as b on b.id = p.branch_id
  where (p_branch_id is null or p.branch_id = p_branch_id)
    and (p_date_from is null or (p.taken_at at time zone 'Asia/Manila')::date >= p_date_from)
    and (p_date_to is null or (p.taken_at at time zone 'Asia/Manila')::date <= p_date_to)
    and (p_before is null or p.taken_at < p_before)
  order by p.taken_at desc, p.id
  limit least(greatest(coalesce(p_limit, 60), 1), 200);
end;
$$;

create or replace function public.sa_get_camera_photo(p_photo_id uuid)
returns table(photo_id uuid, taken_at timestamptz, content_type text, file_base64 text)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.current_app_user(array['super_admin']::public.app_role[]);
  return query
  select p.id, p.taken_at, p.content_type, replace(encode(p.image_data, 'base64'), E'\n', '')
  from public.app_camera_photo as p where p.id = p_photo_id;
  if not found then raise exception 'Photo not found' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.sa_delete_camera_photo(p_photo_id uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  v_photo record;
begin
  perform private.current_app_user(array['super_admin']::public.app_role[]);
  delete from public.app_camera_photo as p where p.id = p_photo_id
  returning p.uploader_name, p.branch_id, p.taken_at, p.location_label into v_photo;
  if not found then raise exception 'Photo not found' using errcode = 'P0002'; end if;
  perform private.audit('camera_photo_deleted', p_photo_id, v_photo.uploader_name, jsonb_build_object(
    'branch_id', v_photo.branch_id, 'taken_at', v_photo.taken_at, 'location', v_photo.location_label
  ));
end;
$$;

revoke all on function public.sa_list_camera_photos(uuid, date, date, timestamptz, integer) from public, anon;
revoke all on function public.sa_get_camera_photo(uuid) from public, anon;
revoke all on function public.sa_delete_camera_photo(uuid) from public, anon;
grant execute on function public.sa_list_camera_photos(uuid, date, date, timestamptz, integer) to authenticated;
grant execute on function public.sa_get_camera_photo(uuid) to authenticated;
grant execute on function public.sa_delete_camera_photo(uuid) to authenticated;
