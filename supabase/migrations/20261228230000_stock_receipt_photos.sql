-- Photos of the receipt (DR, invoice) of stock TAFI receives, kept with the batch.
--
-- * TAFI Admin adds them while receiving stock, or later to a batch. One photo can belong to every
--   batch of the same delivery, and a batch can have several photos.
-- * TAFI Admin, the Accountant and the Super Admin (with their own TAFI session) can see them.
-- * A photo can be taken off a batch only for 24 hours, so the records stay.
create table public.tafi_stock_receipt_photo (
  id uuid primary key,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  image_data bytea not null check (octet_length(image_data) between 1 and 6291456),
  uploaded_by_tafi_admin_id uuid references public.tafi_admin (id) on delete set null,
  uploaded_at timestamptz not null default now()
);
create table public.tafi_stock_batch_receipt (
  batch_id bigint not null references public.tafi_stock_batch (id) on delete cascade,
  photo_id uuid not null references public.tafi_stock_receipt_photo (id) on delete cascade,
  linked_at timestamptz not null default now(),
  primary key (batch_id, photo_id)
);
create index tafi_stock_batch_receipt_photo_idx on public.tafi_stock_batch_receipt (photo_id);
alter table public.tafi_stock_receipt_photo enable row level security;
alter table public.tafi_stock_batch_receipt enable row level security;
revoke all on public.tafi_stock_receipt_photo, public.tafi_stock_batch_receipt from public, anon, authenticated;

-- p_photo_id is made by the screen: sending the same photo again changes nothing.
create function public.tafi_admin_save_receipt_photo(
  p_session_token uuid, p_photo_id uuid, p_content_type text, p_file_base64 text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.tafi_admin_id_for(p_session_token);
  v_data bytea;
  v_type text;
begin
  if p_photo_id is null or p_file_base64 is null or length(p_file_base64) > 8500000 then
    raise exception 'The photo is missing or too large (6 MB at most).' using errcode = '22023';
  end if;
  begin
    v_data := decode(p_file_base64, 'base64');
  exception when others then
    raise exception 'The photo could not be read.' using errcode = '22023';
  end;
  -- The type comes from the file itself, not from what the screen says.
  v_type := case
    when substring(v_data from 1 for 3) = '\xffd8ff'::bytea then 'image/jpeg'
    when substring(v_data from 1 for 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
    when substring(v_data from 1 for 4) = '\x52494646'::bytea and substring(v_data from 9 for 4) = '\x57454250'::bytea then 'image/webp' end;
  if v_type is null then
    raise exception 'Only JPG, PNG or WEBP photos can be saved.' using errcode = '22023';
  end if;
  -- Photos sent for a delivery that was never saved.
  delete from public.tafi_stock_receipt_photo as photo
  where photo.uploaded_at < now() - interval '1 day'
    and not exists (select 1 from public.tafi_stock_batch_receipt as link where link.photo_id = photo.id);
  insert into public.tafi_stock_receipt_photo (id, content_type, image_data, uploaded_by_tafi_admin_id)
  values (p_photo_id, v_type, v_data, v_admin)
  on conflict (id) do nothing;
  return p_photo_id;
end;
$$;

create function public.tafi_admin_link_receipt_photos(p_session_token uuid, p_batch_id bigint, p_photo_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  if not exists (select 1 from public.tafi_stock_batch where id = p_batch_id) then
    raise exception 'The batch was not found.' using errcode = '22023';
  end if;
  if (select count(*) from public.tafi_stock_receipt_photo as photo where photo.id = any (p_photo_ids)) <> coalesce(cardinality(p_photo_ids), 0) then
    raise exception 'A receipt photo was not saved. Add it again.' using errcode = '22023';
  end if;
  insert into public.tafi_stock_batch_receipt (batch_id, photo_id)
  select p_batch_id, photo_id from unnest(p_photo_ids) as photo_id
  on conflict do nothing;
  if (select count(*) from public.tafi_stock_batch_receipt where batch_id = p_batch_id) > 10 then
    raise exception 'A batch can have at most 10 receipt photos.' using errcode = '22023';
  end if;
end;
$$;

create function public.tafi_admin_unlink_receipt_photo(p_session_token uuid, p_batch_id bigint, p_photo_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  delete from public.tafi_stock_batch_receipt as link
  where link.batch_id = p_batch_id and link.photo_id = p_photo_id and link.linked_at > now() - interval '24 hours';
  if not found then
    raise exception 'A receipt photo can be removed only within 24 hours.' using errcode = '22023';
  end if;
  delete from public.tafi_stock_receipt_photo as photo
  where photo.id = p_photo_id
    and not exists (select 1 from public.tafi_stock_batch_receipt as link where link.photo_id = photo.id);
end;
$$;

-- TAFI Admin and Accountant. The list has no pictures in it, so it stays small.
create function public.office_list_receipt_photos(p_session_token uuid)
returns table (batch_id bigint, photo_id uuid, uploaded_at timestamptz, uploaded_by text, can_remove boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := private.finance_session_role(p_session_token);
begin
  return query
  select link.batch_id, photo.id, photo.uploaded_at, admin.name::text,
    v_role = 'TAFI Admin' and link.linked_at > now() - interval '24 hours'
  from public.tafi_stock_batch_receipt as link
  join public.tafi_stock_receipt_photo as photo on photo.id = link.photo_id
  left join public.tafi_admin as admin on admin.id = photo.uploaded_by_tafi_admin_id
  order by link.batch_id, photo.uploaded_at, photo.id;
end;
$$;

create function public.office_get_receipt_photo(p_session_token uuid, p_photo_id uuid)
returns table (content_type text, file_base64 text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);
  return query
  select photo.content_type, translate(encode(photo.image_data, 'base64'), E'\n', '')
  from public.tafi_stock_receipt_photo as photo
  where photo.id = p_photo_id;
end;
$$;

revoke all on function public.tafi_admin_save_receipt_photo(uuid, uuid, text, text) from public, anon;
revoke all on function public.tafi_admin_link_receipt_photos(uuid, bigint, uuid[]) from public, anon;
revoke all on function public.tafi_admin_unlink_receipt_photo(uuid, bigint, uuid) from public, anon;
revoke all on function public.office_list_receipt_photos(uuid) from public, anon;
revoke all on function public.office_get_receipt_photo(uuid, uuid) from public, anon;
grant execute on function public.tafi_admin_save_receipt_photo(uuid, uuid, text, text) to authenticated;
grant execute on function public.tafi_admin_link_receipt_photos(uuid, bigint, uuid[]) to authenticated;
grant execute on function public.tafi_admin_unlink_receipt_photo(uuid, bigint, uuid) to authenticated;
grant execute on function public.office_list_receipt_photos(uuid) to authenticated;
grant execute on function public.office_get_receipt_photo(uuid, uuid) to authenticated;
