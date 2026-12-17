-- Daily order slip photos, taken with the Branch Admin phone app.
-- Photos are shrunk on the phone before upload; a small thumbnail is stored next to each one
-- so the day list loads quickly without downloading the full pictures.

create table if not exists public.branch_order_slip_photo (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch(id) on delete cascade,
  slip_date date not null,
  file_name text not null,
  content_type text not null,
  image_data bytea not null,
  thumb_data bytea not null,
  uploaded_by_branch_admin_id uuid references public.branch_admin(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  constraint branch_order_slip_photo_image_size check (octet_length(image_data) between 1 and 10485760),
  constraint branch_order_slip_photo_thumb_size check (octet_length(thumb_data) between 1 and 524288),
  constraint branch_order_slip_photo_type check (content_type in ('image/jpeg', 'image/png', 'image/webp'))
);
alter table public.branch_order_slip_photo enable row level security;
create index if not exists branch_order_slip_photo_branch_date_idx
  on public.branch_order_slip_photo (branch_id, slip_date desc, uploaded_at desc);

-- Branch and admin of a valid Branch Admin session.
create or replace function private.branch_admin_from_session(p_session_token uuid, out branch_admin_id uuid, out branch_id uuid)
language plpgsql stable security definer set search_path to ''
as $$
begin
  select ba.id, ba.branch_id into branch_admin_id, branch_id
  from public.branch_admin_session as s
  join public.branch_admin as ba on ba.id = s.branch_admin_id
  where s.session_token = p_session_token and s.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
end;
$$;
revoke all on function private.branch_admin_from_session(uuid) from public;

create or replace function public.branch_admin_upload_order_slip(
  p_session_token uuid, p_slip_date date, p_file_name text, p_content_type text,
  p_file_base64 text, p_thumb_base64 text
) returns uuid
language plpgsql security definer set search_path to '' set statement_timeout to '60s'
as $$
declare
  v_admin record;
  v_image bytea;
  v_thumb bytea;
  v_id uuid;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  select * into v_admin from private.branch_admin_from_session(p_session_token);
  if p_slip_date is null then raise exception 'Select the order slip date'; end if;
  if p_slip_date > v_today then raise exception 'The order slip date cannot be in the future'; end if;
  if p_slip_date < v_today - 60 then raise exception 'Order slips can be added for the last 60 days only'; end if;
  if nullif(trim(p_file_name), '') is null or length(trim(p_file_name)) > 255 then
    raise exception 'Photo name must be between 1 and 255 characters';
  end if;
  if p_content_type is null or p_content_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Use a JPEG, PNG or WebP photo';
  end if;
  if coalesce(length(p_file_base64), 0) = 0 or length(p_file_base64) > 13981016 then
    raise exception 'Each photo must be no larger than 10 MB';
  end if;
  if coalesce(length(p_thumb_base64), 0) = 0 or length(p_thumb_base64) > 699052 then
    raise exception 'The photo preview is missing or too large';
  end if;
  v_image := decode(p_file_base64, 'base64');
  v_thumb := decode(p_thumb_base64, 'base64');

  insert into public.branch_order_slip_photo (branch_id, slip_date, file_name, content_type, image_data, thumb_data, uploaded_by_branch_admin_id)
  values (v_admin.branch_id, p_slip_date, trim(p_file_name), p_content_type, v_image, v_thumb, v_admin.branch_admin_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Days that have order slips, newest first, with how many photos each.
create or replace function public.branch_admin_list_order_slip_dates(p_session_token uuid, p_limit integer default 90)
returns table(slip_date date, photo_count integer, last_uploaded_at timestamptz)
language plpgsql stable security definer set search_path to ''
as $$
declare v_admin record;
begin
  select * into v_admin from private.branch_admin_from_session(p_session_token);
  return query
  select p.slip_date, count(*)::integer, max(p.uploaded_at)
  from public.branch_order_slip_photo as p
  where p.branch_id = v_admin.branch_id
  group by p.slip_date
  order by p.slip_date desc
  limit least(greatest(coalesce(p_limit, 90), 1), 366);
end;
$$;

-- Photos of one day, with their thumbnails.
create or replace function public.branch_admin_list_order_slips(p_session_token uuid, p_slip_date date)
returns table(photo_id uuid, slip_date date, file_name text, uploaded_at timestamptz, uploaded_by text, can_delete boolean, thumb_base64 text)
language plpgsql stable security definer set search_path to ''
as $$
declare v_admin record;
begin
  select * into v_admin from private.branch_admin_from_session(p_session_token);
  return query
  select p.id, p.slip_date, p.file_name, p.uploaded_at, ba.name::text,
    p.uploaded_at > now() - interval '24 hours',
    replace(encode(p.thumb_data, 'base64'), E'\n', '')
  from public.branch_order_slip_photo as p
  left join public.branch_admin as ba on ba.id = p.uploaded_by_branch_admin_id
  where p.branch_id = v_admin.branch_id and p.slip_date = p_slip_date
  order by p.uploaded_at, p.id;
end;
$$;

create or replace function public.branch_admin_get_order_slip(p_session_token uuid, p_photo_id uuid)
returns table(photo_id uuid, slip_date date, file_name text, content_type text, file_base64 text)
language plpgsql stable security definer set search_path to ''
as $$
declare v_admin record;
begin
  select * into v_admin from private.branch_admin_from_session(p_session_token);
  return query
  select p.id, p.slip_date, p.file_name, p.content_type, replace(encode(p.image_data, 'base64'), E'\n', '')
  from public.branch_order_slip_photo as p
  where p.id = p_photo_id and p.branch_id = v_admin.branch_id;
  if not found then raise exception 'Order slip photo was not found in this branch'; end if;
end;
$$;

-- A wrong photo can be removed within 24 hours of uploading it; after that it is kept as a record.
create or replace function public.branch_admin_delete_order_slip(p_session_token uuid, p_photo_id uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v_admin record;
begin
  select * into v_admin from private.branch_admin_from_session(p_session_token);
  delete from public.branch_order_slip_photo as p
  where p.id = p_photo_id and p.branch_id = v_admin.branch_id
    and p.uploaded_at > now() - interval '24 hours';
  if not found then
    raise exception 'This photo can no longer be removed (only within 24 hours of uploading)';
  end if;
end;
$$;

revoke all on function public.branch_admin_upload_order_slip(uuid, date, text, text, text, text) from public;
revoke all on function public.branch_admin_list_order_slip_dates(uuid, integer) from public;
revoke all on function public.branch_admin_list_order_slips(uuid, date) from public;
revoke all on function public.branch_admin_get_order_slip(uuid, uuid) from public;
revoke all on function public.branch_admin_delete_order_slip(uuid, uuid) from public;
grant execute on function public.branch_admin_upload_order_slip(uuid, date, text, text, text, text) to authenticated;
grant execute on function public.branch_admin_list_order_slip_dates(uuid, integer) to authenticated;
grant execute on function public.branch_admin_list_order_slips(uuid, date) to authenticated;
grant execute on function public.branch_admin_get_order_slip(uuid, uuid) to authenticated;
grant execute on function public.branch_admin_delete_order_slip(uuid, uuid) to authenticated;

-- Other phones of the same branch see new slips without refreshing.
drop trigger if exists branch_order_slip_photo_live_update on public.branch_order_slip_photo;
create trigger branch_order_slip_photo_live_update
  after insert or update or delete on public.branch_order_slip_photo
  for each statement execute function private.broadcast_table_change();
