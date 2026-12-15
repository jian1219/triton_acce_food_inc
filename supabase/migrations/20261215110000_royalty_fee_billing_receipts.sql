-- Receipt images (deposit slips, check photos) attached to a monthly royalty fee billing.
-- TAFI Admin and Accountant can upload several images per billing, view and delete them.
-- Each image is tagged with the payment it proves: the 20% check, the 80% cash, or other.

create table public.branch_royalty_fee_receipt (
  id uuid primary key default gen_random_uuid(),
  billing_id uuid not null references public.branch_royalty_fee_billing(id) on delete cascade,
  payment_part text not null default 'other' check (payment_part in ('check', 'cash', 'other')),
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  image_data bytea not null check (octet_length(image_data) between 1 and 10485760),
  uploaded_by_role text not null,
  uploaded_at timestamptz not null default now()
);

create index branch_royalty_fee_receipt_billing_idx
  on public.branch_royalty_fee_receipt (billing_id, uploaded_at);

alter table public.branch_royalty_fee_receipt enable row level security;
revoke all on public.branch_royalty_fee_receipt from public, anon, authenticated;

create function public.tafi_admin_upload_royalty_fee_receipt(
  p_session_token uuid,
  p_billing_id uuid,
  p_payment_part text,
  p_file_name text,
  p_content_type text,
  p_file_base64 text
)
returns uuid
language plpgsql
security definer
set search_path = ''
set statement_timeout = '60s'
as $$
declare
  v_role text;
  v_image bytea;
  v_id uuid;
begin
  v_role := private.finance_session_role(p_session_token);

  if p_billing_id is null or not exists (
    select 1 from public.branch_royalty_fee_billing as f where f.id = p_billing_id
  ) then
    raise exception 'Save the billing before adding receipts.';
  end if;
  if coalesce(p_payment_part, '') not in ('check', 'cash', 'other') then
    raise exception 'Choose whether the receipt is for the 20%% check, the 80%% cash, or other.';
  end if;
  if nullif(btrim(p_file_name), '') is null or length(btrim(p_file_name)) > 255 then
    raise exception 'Image file name must be between 1 and 255 characters.';
  end if;
  if p_content_type is null or p_content_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Upload a JPEG, PNG, or WebP image.';
  end if;
  if p_file_base64 is null or length(p_file_base64) = 0 or length(p_file_base64) > 13981016 then
    raise exception 'Receipt images must be no larger than 10 MB.';
  end if;

  v_image := decode(p_file_base64, 'base64');
  if octet_length(v_image) = 0 or octet_length(v_image) > 10485760 then
    raise exception 'Receipt images must be no larger than 10 MB.';
  end if;

  insert into public.branch_royalty_fee_receipt (billing_id, payment_part, file_name, content_type, image_data, uploaded_by_role)
  values (p_billing_id, p_payment_part, btrim(p_file_name), p_content_type, v_image, v_role)
  returning id into v_id;

  return v_id;
end;
$$;

-- Receipt details without image data, for one billing.
create function public.tafi_admin_list_royalty_fee_receipts(p_session_token uuid, p_billing_id uuid)
returns table (
  receipt_id uuid, payment_part text, file_name text, content_type text,
  size_bytes integer, uploaded_by_role text, uploaded_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);

  return query
  select r.id, r.payment_part, r.file_name, r.content_type, octet_length(r.image_data),
    r.uploaded_by_role, r.uploaded_at
  from public.branch_royalty_fee_receipt as r
  where r.billing_id = p_billing_id
  order by r.uploaded_at, r.id;
end;
$$;

-- Receipt counts for every billing in a year, for the table's receipt column.
create function public.tafi_admin_count_royalty_fee_receipts(p_session_token uuid, p_year integer)
returns table (billing_id uuid, receipt_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);

  return query
  select r.billing_id, count(*)::integer
  from public.branch_royalty_fee_receipt as r
  join public.branch_royalty_fee_billing as f on f.id = r.billing_id
  where f.billing_month >= make_date(p_year, 1, 1)
    and f.billing_month < make_date(p_year + 1, 1, 1)
  group by r.billing_id;
end;
$$;

create function public.tafi_admin_get_royalty_fee_receipt(p_session_token uuid, p_receipt_id uuid)
returns table (receipt_id uuid, file_name text, content_type text, file_base64 text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);

  return query
  select r.id, r.file_name, r.content_type, translate(encode(r.image_data, 'base64'), E'\n', '')
  from public.branch_royalty_fee_receipt as r
  where r.id = p_receipt_id;

  if not found then
    raise exception 'Receipt was not found.';
  end if;
end;
$$;

create function public.tafi_admin_delete_royalty_fee_receipt(p_session_token uuid, p_receipt_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);

  delete from public.branch_royalty_fee_receipt as r where r.id = p_receipt_id;
  if not found then
    raise exception 'Receipt was not found.';
  end if;
end;
$$;

revoke all on function public.tafi_admin_upload_royalty_fee_receipt(uuid, uuid, text, text, text, text) from public, anon;
revoke all on function public.tafi_admin_list_royalty_fee_receipts(uuid, uuid) from public, anon;
revoke all on function public.tafi_admin_count_royalty_fee_receipts(uuid, integer) from public, anon;
revoke all on function public.tafi_admin_get_royalty_fee_receipt(uuid, uuid) from public, anon;
revoke all on function public.tafi_admin_delete_royalty_fee_receipt(uuid, uuid) from public, anon;

grant execute on function public.tafi_admin_upload_royalty_fee_receipt(uuid, uuid, text, text, text, text) to authenticated;
grant execute on function public.tafi_admin_list_royalty_fee_receipts(uuid, uuid) to authenticated;
grant execute on function public.tafi_admin_count_royalty_fee_receipts(uuid, integer) to authenticated;
grant execute on function public.tafi_admin_get_royalty_fee_receipt(uuid, uuid) to authenticated;
grant execute on function public.tafi_admin_delete_royalty_fee_receipt(uuid, uuid) to authenticated;
