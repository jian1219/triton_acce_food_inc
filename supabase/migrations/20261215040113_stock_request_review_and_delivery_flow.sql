-- stock_request_review_and_delivery_flow
--
-- Branch stock request flow:
--   pending   Branch Admin sent the request
--   approved  TAFI Admin reviewed it (quantity may be changed)       <- new
--   rejected  TAFI Admin turned it down, with a reason               <- new
--   preparing TAFI Admin is scanning the items out (only from approved now)
--   delivered TAFI Admin released it; HOITF No. assigned, TAFI stock deducted
--   received  Branch Admin counted it. If fewer arrived than delivered, the line is reported
--             missing and TAFI Admin decides: re-deliver the missing quantity or write it off.
--
-- Requests already in 'preparing' keep working unchanged.

-- ---------------------------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------------------------

alter table public.branch_stock_requests
  add column quantity_branch_requested numeric(14, 3),
  add column reviewed_at timestamptz,
  add column reviewed_by_tafi_admin_id uuid references public.tafi_admin (id) on delete set null,
  add column review_note text,
  add column receipt_note text,
  add column discrepancy_status text,
  add column discrepancy_resolved_at timestamptz,
  add column discrepancy_resolved_by_tafi_admin_id uuid references public.tafi_admin (id) on delete set null,
  add column discrepancy_resolution_note text,
  add column redelivery_of_request_id uuid references public.branch_stock_requests (id) on delete set null;

comment on column public.branch_stock_requests.quantity_branch_requested is
  'Total the branch originally asked for. quantity_requested is what TAFI approved / will deliver.';

update public.branch_stock_requests
set quantity_branch_requested = quantity_requested
where quantity_branch_requested is null;

-- Keeps the branch's original quantity on every new request, whichever function inserts it.
create function private.branch_stock_request_keep_original_quantity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.quantity_branch_requested is null then
    new.quantity_branch_requested := new.quantity_requested;
  end if;
  return new;
end;
$$;

create trigger branch_stock_request_keep_original_quantity
before insert on public.branch_stock_requests
for each row execute function private.branch_stock_request_keep_original_quantity();

alter table public.branch_stock_requests
  alter column quantity_branch_requested set not null;

-- ---------------------------------------------------------------------------------------------
-- Status rules
-- ---------------------------------------------------------------------------------------------

alter table public.branch_stock_requests
  drop constraint branch_stock_requests_status_check,
  drop constraint branch_stock_requests_delivery_receipt_check;

alter table public.branch_stock_requests
  add constraint branch_stock_requests_status_check check (
    status = any (array['pending', 'approved', 'rejected', 'preparing', 'delivered', 'received'])
  ),
  add constraint branch_stock_requests_delivery_receipt_check check (
    (
      status in ('pending', 'approved', 'rejected')
      and preparation_id is null
      and quantity_delivered is null and delivered_at is null and delivered_by_tafi_admin_id is null
      and quantity_received is null and received_at is null and received_by_branch_admin_id is null
      and (status = 'pending') = (reviewed_at is null)
    ) or (
      status = 'preparing'
      and preparation_id is not null
      and quantity_delivered is null and delivered_at is null and delivered_by_tafi_admin_id is null
      and quantity_received is null and received_at is null and received_by_branch_admin_id is null
    ) or (
      status = 'delivered'
      and quantity_delivered > 0 and quantity_delivered <= quantity_requested
      and delivered_at is not null and delivered_by_tafi_admin_id is not null
      and quantity_received is null and received_at is null and received_by_branch_admin_id is null
    ) or (
      status = 'received'
      and quantity_delivered > 0 and quantity_delivered <= quantity_requested
      and delivered_at is not null and delivered_by_tafi_admin_id is not null
      and quantity_received >= 0 and quantity_received <= quantity_delivered
      and received_at is not null and received_by_branch_admin_id is not null
    )
  ),
  add constraint branch_stock_requests_rejection_reason_check check (
    status <> 'rejected' or nullif(btrim(review_note), '') is not null
  ),
  add constraint branch_stock_requests_discrepancy_check check (
    (discrepancy_status is null
      and discrepancy_resolved_at is null
      and discrepancy_resolved_by_tafi_admin_id is null)
    or (
      status = 'received'
      and quantity_received < quantity_delivered
      and (
        (discrepancy_status = 'reported'
          and discrepancy_resolved_at is null
          and discrepancy_resolved_by_tafi_admin_id is null)
        or (discrepancy_status in ('redelivered', 'written_off')
          and discrepancy_resolved_at is not null)
      )
    )
  );

create index branch_stock_requests_discrepancy_idx
  on public.branch_stock_requests (discrepancy_status)
  where discrepancy_status is not null;

create index branch_stock_requests_redelivery_of_idx
  on public.branch_stock_requests (redelivery_of_request_id)
  where redelivery_of_request_id is not null;

-- ---------------------------------------------------------------------------------------------
-- TAFI Admin: review pending requests
-- ---------------------------------------------------------------------------------------------

-- p_decisions: [{ "request_id": uuid, "action": "approve" | "reject", "quantity": n, "note": text }]
-- "quantity" is the total to deliver (defaults to what the branch asked for).
create function public.tafi_admin_review_stock_requests(p_session_token uuid, p_decisions jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tafi_admin_id uuid;
  v_decision record;
  v_request public.branch_stock_requests%rowtype;
  v_quantity numeric;
  v_note text;
  v_count integer := 0;
begin
  select admin_session.tafi_admin_id
  into v_tafi_admin_id
  from public.tafi_admin_session as admin_session
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;

  if p_decisions is null or jsonb_typeof(p_decisions) <> 'array' or jsonb_array_length(p_decisions) = 0 then
    raise exception 'Choose at least one request to review.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_decisions) as d(request_id uuid)
    group by d.request_id
    having d.request_id is null or count(*) > 1
  ) then
    raise exception 'Each request can only be reviewed once per save.';
  end if;

  perform request.id
  from public.branch_stock_requests as request
  where request.id in (select d.request_id from jsonb_to_recordset(p_decisions) as d(request_id uuid))
  order by request.id
  for update;

  for v_decision in
    select d.request_id, lower(btrim(d.action)) as action, d.quantity, d.note
    from jsonb_to_recordset(p_decisions) as d(request_id uuid, action text, quantity numeric, note text)
  loop
    select * into v_request
    from public.branch_stock_requests
    where id = v_decision.request_id;
    if not found then
      raise exception 'A stock request in this review no longer exists. Refresh and try again.';
    end if;
    if v_request.status <> 'pending' then
      raise exception 'A stock request in this review was already reviewed. Refresh and try again.';
    end if;
    v_note := nullif(btrim(v_decision.note), '');

    if v_decision.action = 'approve' then
      v_quantity := coalesce(v_decision.quantity, v_request.quantity_requested);
      if v_quantity <= 0 or v_quantity <> trunc(v_quantity) or v_quantity > 99999999999 then
        raise exception 'Approved quantity must be a whole number greater than zero.';
      end if;
      update public.branch_stock_requests
      set status = 'approved',
          quantity_requested_base = case
            when v_quantity = quantity_requested then quantity_requested_base
            when v_quantity > quantity_buffer then v_quantity - quantity_buffer
            else v_quantity
          end,
          quantity_buffer = case
            when v_quantity = quantity_requested or v_quantity > quantity_buffer then quantity_buffer
            else 0
          end,
          quantity_requested = v_quantity,
          reviewed_at = now(),
          reviewed_by_tafi_admin_id = v_tafi_admin_id,
          review_note = v_note
      where id = v_request.id;
    elsif v_decision.action = 'reject' then
      if v_note is null then
        raise exception 'Give the branch a reason when rejecting an item.';
      end if;
      update public.branch_stock_requests
      set status = 'rejected',
          reviewed_at = now(),
          reviewed_by_tafi_admin_id = v_tafi_admin_id,
          review_note = v_note
      where id = v_request.id;
    else
      raise exception 'Each review must approve or reject.';
    end if;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Preparation now starts only from approved requests.
create or replace function public.tafi_admin_start_stock_request_preparation(p_session_token uuid, p_request_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tafi_admin_id uuid;
  v_preparation_id uuid;
  v_request_count integer;
  v_branch_count integer;
  v_request_date_count integer;
  v_branch_id uuid;
  v_request_date date;
begin
  select admin_session.tafi_admin_id
  into v_tafi_admin_id
  from public.tafi_admin_session as admin_session
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;
  if p_request_ids is null or cardinality(p_request_ids) = 0 then
    raise exception 'At least one stock request is required';
  end if;
  perform request.id
  from public.branch_stock_requests as request
  where request.id = any(p_request_ids)
  order by request.id
  for update;
  select count(*)::integer,
         count(distinct request.branch_id)::integer,
         count(distinct (request.created_at at time zone 'Asia/Manila')::date)::integer,
         (array_agg(request.branch_id))[1],
         min((request.created_at at time zone 'Asia/Manila')::date)
  into v_request_count, v_branch_count, v_request_date_count,
       v_branch_id, v_request_date
  from public.branch_stock_requests as request
  where request.id = any(p_request_ids);
  if v_request_count <> cardinality(p_request_ids) then
    raise exception 'One or more stock requests are missing or duplicated';
  end if;
  if v_branch_count <> 1 or v_request_date_count <> 1 then
    raise exception 'Requests must belong to the same branch and request date';
  end if;
  if exists (
    select 1
    from public.branch_stock_requests as request
    where request.id = any(p_request_ids)
      and (request.status <> 'approved' or request.preparation_id is not null)
  ) then
    raise exception 'Only approved requests can be prepared. Review the request first.';
  end if;
  insert into public.tafi_stock_request_preparations (branch_id, request_date, started_by_tafi_admin_id)
  values (v_branch_id, v_request_date, v_tafi_admin_id)
  returning id into v_preparation_id;
  update public.branch_stock_requests
  set status = 'preparing',
      preparation_id = v_preparation_id
  where id = any(p_request_ids);
  return v_preparation_id;
end;
$$;

-- Fix: saving a scanned barcode into a preparation failed with
-- 'column reference "barcode" is ambiguous' (the ON CONFLICT column list clashed with the
-- function's output column). Same function, conflict target named by constraint.
create or replace function public.tafi_admin_save_stock_request_preparation_item(
  p_session_token uuid,
  p_preparation_id uuid,
  p_barcode text,
  p_quantity bigint,
  p_unit_price numeric default null::numeric
)
returns table (item_id uuid, barcode text, stock_inventory_id uuid, stock_no text, category text,
               item_description text, unit_of_measure text, quantity bigint, unit_price numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_barcode text := nullif(btrim(p_barcode), '');
  v_scan record;
  v_requested numeric;
  v_other_prepared numeric;
  v_item_id uuid;
begin
  if not exists (
    select 1
    from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Prepared quantity must be a whole number greater than zero.';
  end if;
  if p_unit_price is not null and (
    p_unit_price < 0 or p_unit_price > 9999999999.99 or p_unit_price <> round(p_unit_price, 2)
  ) then
    raise exception 'Unit price must be zero or greater and have no more than two decimal places.';
  end if;
  if v_barcode is null then
    raise exception 'A barcode is required.';
  end if;
  perform 1
  from public.tafi_stock_request_preparations as preparation
  where preparation.id = p_preparation_id
    and preparation.status = 'preparing'
  for update;
  if not found then
    raise exception 'This stock request is no longer being prepared.';
  end if;
  select saved.barcode, saved.stock_no, saved.item_description, saved.unit_of_measure, saved.scan_count,
         stock.id as stock_inventory_id, inventory.category
  into v_scan
  from public.tafi_admin_stock_in_scans as saved
  join public.tafi_stock_inventory as stock on stock.stock_no = saved.stock_no
  join public.inventory_information as inventory on inventory.id = stock.inventory_id
  where saved.barcode = v_barcode
  for update of saved;
  if not found then
    raise exception 'This barcode is not in TAFI Barcode Inventory.';
  end if;
  if v_scan.scan_count < p_quantity then
    raise exception 'Prepared quantity exceeds the remaining quantity for this barcode.';
  end if;
  if not exists (
    select 1
    from public.branch_stock_requests as request
    where request.preparation_id = p_preparation_id
      and request.stock_inventory_id = v_scan.stock_inventory_id
  ) then
    raise exception 'This item is not part of the selected stock request.';
  end if;
  select coalesce(sum(request.quantity_requested), 0)
  into v_requested
  from public.branch_stock_requests as request
  where request.preparation_id = p_preparation_id
    and request.stock_inventory_id = v_scan.stock_inventory_id;
  select coalesce(sum(item.quantity), 0)
  into v_other_prepared
  from public.tafi_stock_request_preparation_items as item
  where item.preparation_id = p_preparation_id
    and item.stock_inventory_id = v_scan.stock_inventory_id
    and item.barcode <> v_barcode;
  if v_other_prepared + p_quantity > v_requested then
    raise exception 'Prepared quantity cannot exceed the requested quantity for this item.';
  end if;
  insert into public.tafi_stock_request_preparation_items as item (
    preparation_id, stock_inventory_id, barcode, stock_no, category,
    item_description, unit_of_measure, quantity, unit_price
  )
  values (
    p_preparation_id, v_scan.stock_inventory_id, v_scan.barcode, v_scan.stock_no, v_scan.category,
    v_scan.item_description, v_scan.unit_of_measure, p_quantity, p_unit_price
  )
  on conflict on constraint tafi_stock_request_preparation_items_preparation_id_barcode_key do update
  set stock_inventory_id = excluded.stock_inventory_id,
      stock_no = excluded.stock_no,
      category = excluded.category,
      item_description = excluded.item_description,
      unit_of_measure = excluded.unit_of_measure,
      quantity = excluded.quantity,
      unit_price = excluded.unit_price,
      updated_at = now()
  returning item.id into v_item_id;
  return query
  select item.id, item.barcode, item.stock_inventory_id, item.stock_no, item.category,
         item.item_description, item.unit_of_measure, item.quantity, item.unit_price
  from public.tafi_stock_request_preparation_items as item
  where item.id = v_item_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Branch Admin: count the delivery, confirm it, report missing items
-- ---------------------------------------------------------------------------------------------

-- p_items: [{ "request_id": uuid, "quantity_received": n, "note": text }] for every delivered
-- line of the HOITF. Received stock goes into branch inventory at the HOITF unit cost.
create function public.branch_admin_confirm_stock_delivery(
  p_session_token uuid,
  p_preparation_id uuid,
  p_items jsonb
)
returns table (received_count integer, missing_count integer, hoitf_number text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
  v_item record;
  v_delivered_count integer;
  v_received integer := 0;
  v_missing integer := 0;
begin
  select branch_admin.branch_id
  into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as branch_admin
    on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  perform 1
  from public.tafi_stock_request_preparations as preparation
  where preparation.id = p_preparation_id
    and preparation.branch_id = v_branch_id
    and preparation.status = 'delivered'
  for update;
  if not found then
    raise exception 'This delivery was not found for your branch.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Enter the counted quantity for every delivered item.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as i(request_id uuid)
    group by i.request_id
    having i.request_id is null or count(*) > 1
  ) then
    raise exception 'Each delivered item can only be counted once.';
  end if;

  perform request.id
  from public.branch_stock_requests as request
  where request.preparation_id = p_preparation_id
  order by request.id
  for update;

  select count(*)::integer
  into v_delivered_count
  from public.branch_stock_requests as request
  where request.preparation_id = p_preparation_id
    and request.branch_id = v_branch_id
    and request.status = 'delivered';
  if v_delivered_count = 0 then
    raise exception 'This delivery was already confirmed.';
  end if;
  if v_delivered_count <> jsonb_array_length(p_items)
    or exists (
      select 1
      from jsonb_to_recordset(p_items) as i(request_id uuid)
      left join public.branch_stock_requests as request
        on request.id = i.request_id
        and request.preparation_id = p_preparation_id
        and request.status = 'delivered'
      where request.id is null
    ) then
    raise exception 'Count every item on this delivery before confirming. Refresh if the delivery changed.';
  end if;

  for v_item in
    select i.request_id, i.quantity_received, nullif(btrim(i.note), '') as note, request.quantity_delivered
    from jsonb_to_recordset(p_items) as i(request_id uuid, quantity_received numeric, note text)
    join public.branch_stock_requests as request on request.id = i.request_id
    order by i.request_id
  loop
    if v_item.quantity_received is null
      or v_item.quantity_received < 0
      or v_item.quantity_received <> trunc(v_item.quantity_received) then
      raise exception 'Counted quantities must be whole numbers, zero or more.';
    end if;
    if v_item.quantity_received > v_item.quantity_delivered then
      raise exception 'A counted quantity is more than was delivered. Check the count, or contact TAFI Admin about extra items.';
    end if;

    perform public.branch_admin_receive_stock_request(p_session_token, v_item.request_id, v_item.quantity_received);

    update public.branch_stock_requests
    set receipt_note = v_item.note,
        discrepancy_status = case when v_item.quantity_received < v_item.quantity_delivered then 'reported' end
    where id = v_item.request_id;

    v_received := v_received + 1;
    if v_item.quantity_received < v_item.quantity_delivered then
      v_missing := v_missing + 1;
    end if;
  end loop;

  return query
  select v_received, v_missing, format('%s-%s', number.hoitf_year, number.hoitf_sequence)
  from (select 1) as one
  left join public.tafi_admin_hoitf_numbers as number on number.preparation_id = p_preparation_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- TAFI Admin: decide on missing items
-- ---------------------------------------------------------------------------------------------

-- p_action 'redeliver': adds an approved request for the missing quantity (prepare it like any
-- other request). p_action 'write_off': closes it without delivering. Returns the new request id
-- for a re-delivery.
create function public.tafi_admin_resolve_stock_delivery_discrepancy(
  p_session_token uuid,
  p_request_id uuid,
  p_action text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tafi_admin_id uuid;
  v_request public.branch_stock_requests%rowtype;
  v_missing numeric;
  v_note text := nullif(btrim(p_note), '');
  v_hoitf text;
  v_new_id uuid;
begin
  select admin_session.tafi_admin_id
  into v_tafi_admin_id
  from public.tafi_admin_session as admin_session
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;

  select * into v_request
  from public.branch_stock_requests
  where id = p_request_id
  for update;
  if not found then
    raise exception 'The reported item was not found.';
  end if;
  if v_request.discrepancy_status is distinct from 'reported' then
    raise exception 'This missing-item report was already handled.';
  end if;

  v_missing := v_request.quantity_delivered - v_request.quantity_received;
  select format('%s-%s', number.hoitf_year, number.hoitf_sequence)
  into v_hoitf
  from public.tafi_admin_hoitf_numbers as number
  where number.preparation_id = v_request.preparation_id;

  if lower(btrim(p_action)) = 'redeliver' then
    insert into public.branch_stock_requests (
      request_group_id, branch_id, stock_inventory_id,
      quantity_requested_base, quantity_buffer, quantity_requested, quantity_branch_requested,
      branch_current_stock, status, reviewed_at, reviewed_by_tafi_admin_id, review_note,
      redelivery_of_request_id
    )
    values (
      gen_random_uuid(), v_request.branch_id, v_request.stock_inventory_id,
      v_missing, 0, v_missing, v_missing,
      coalesce((
        select branch_stock.available
        from public.branch_inventory as branch_stock
        where branch_stock.branch_id = v_request.branch_id
          and branch_stock.stock_inventory_id = v_request.stock_inventory_id
      ), 0),
      'approved', now(), v_tafi_admin_id,
      concat_ws(' ', format('Re-delivery of %s missing from HOITF %s.', trim_scale(v_missing), coalesce(v_hoitf, '—')), v_note),
      v_request.id
    )
    returning id into v_new_id;

    update public.branch_stock_requests
    set discrepancy_status = 'redelivered',
        discrepancy_resolved_at = now(),
        discrepancy_resolved_by_tafi_admin_id = v_tafi_admin_id,
        discrepancy_resolution_note = coalesce(v_note, 'Missing quantity will be re-delivered.')
    where id = v_request.id;
    return v_new_id;
  elsif lower(btrim(p_action)) = 'write_off' then
    if v_note is null then
      raise exception 'Give a reason for writing off the missing items.';
    end if;
    update public.branch_stock_requests
    set discrepancy_status = 'written_off',
        discrepancy_resolved_at = now(),
        discrepancy_resolved_by_tafi_admin_id = v_tafi_admin_id,
        discrepancy_resolution_note = v_note
    where id = v_request.id;
    return null;
  end if;
  raise exception 'Choose to re-deliver or write off the missing items.';
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Request lists (return type changes: drop and recreate)
-- ---------------------------------------------------------------------------------------------

drop function public.branch_admin_list_stock_requests(uuid);
create function public.branch_admin_list_stock_requests(p_session_token uuid)
returns table (
  request_id uuid, request_group_id uuid, stock_inventory_id uuid, stock_no text, item_description text,
  unit_of_measure text, quantity_requested_base numeric, quantity_buffer numeric, quantity_requested numeric,
  branch_current_stock numeric, status text, quantity_delivered numeric, unit_price numeric, total_price numeric,
  created_at timestamptz,
  quantity_branch_requested numeric, quantity_received numeric, reviewed_at timestamptz, review_note text,
  preparation_id uuid, hoitf_number text, delivered_at timestamptz, received_at timestamptz, receipt_note text,
  discrepancy_status text, discrepancy_resolution_note text, redelivery_of_request_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select branch_admin.branch_id
  into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as branch_admin
    on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
  return query
  select request.id, request.request_group_id, stock.id, stock.stock_no, stock.item_description,
         stock.unit_of_measure, request.quantity_requested_base, request.quantity_buffer, request.quantity_requested,
         request.branch_current_stock, request.status, request.quantity_delivered,
         delivered_price.unit_price, delivered_price.total_price, request.created_at,
         request.quantity_branch_requested, request.quantity_received, request.reviewed_at, request.review_note,
         request.preparation_id,
         case when number.preparation_id is not null then format('%s-%s', number.hoitf_year, number.hoitf_sequence) end,
         request.delivered_at, request.received_at, request.receipt_note,
         request.discrepancy_status, request.discrepancy_resolution_note, request.redelivery_of_request_id
  from public.branch_stock_requests as request
  join public.tafi_stock_inventory as stock on stock.id = request.stock_inventory_id
  left join public.tafi_admin_hoitf_numbers as number
    on number.preparation_id = request.preparation_id
    and request.status in ('delivered', 'received')
  left join lateral (
    select case when count(item.id) > 0 and count(item.unit_price) = count(item.id)
                then sum(item.quantity * item.unit_price) / nullif(sum(item.quantity), 0) end as unit_price,
           case when count(item.id) > 0 and count(item.unit_price) = count(item.id)
                then sum(item.quantity * item.unit_price) end as total_price
    from public.tafi_stock_request_preparation_items as item
    where item.preparation_id = request.preparation_id
      and item.stock_inventory_id = request.stock_inventory_id
  ) as delivered_price on true
  where request.branch_id = v_branch_id
  order by request.created_at desc, request.request_group_id;
end;
$$;

drop function public.tafi_admin_list_stock_requests(uuid);
create function public.tafi_admin_list_stock_requests(p_session_token uuid)
returns table (
  request_id uuid, request_group_id uuid, branch_id uuid, branch_name text, stock_inventory_id uuid,
  stock_no text, item_description text, unit_of_measure text, quantity_requested_base numeric,
  quantity_buffer numeric, quantity_requested numeric, branch_current_stock numeric, current_available numeric,
  status text, quantity_delivered numeric, quantity_received numeric, received_at timestamptz,
  created_at timestamptz, preparation_id uuid,
  quantity_branch_requested numeric, reviewed_at timestamptz, review_note text, delivered_at timestamptz,
  hoitf_number text, receipt_note text, discrepancy_status text, discrepancy_resolved_at timestamptz,
  discrepancy_resolution_note text, redelivery_of_request_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;
  return query
  select request.id, request.request_group_id, request.branch_id, branch.name, stock.id,
         stock.stock_no, stock.item_description, stock.unit_of_measure, request.quantity_requested_base,
         request.quantity_buffer, request.quantity_requested, request.branch_current_stock, stock.available,
         request.status, request.quantity_delivered, request.quantity_received, request.received_at,
         request.created_at, request.preparation_id,
         request.quantity_branch_requested, request.reviewed_at, request.review_note, request.delivered_at,
         case when number.preparation_id is not null then format('%s-%s', number.hoitf_year, number.hoitf_sequence) end,
         request.receipt_note, request.discrepancy_status, request.discrepancy_resolved_at,
         request.discrepancy_resolution_note, request.redelivery_of_request_id
  from public.branch_stock_requests as request
  join public.branch as branch on branch.id = request.branch_id
  join public.tafi_stock_inventory as stock on stock.id = request.stock_inventory_id
  left join public.tafi_admin_hoitf_numbers as number
    on number.preparation_id = request.preparation_id
    and request.status in ('delivered', 'received')
  order by request.created_at desc, request.request_group_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- HOITF records (one row per delivered item) for the branch and the accountant
-- ---------------------------------------------------------------------------------------------

create function private.stock_delivery_records(p_branch_id uuid)
returns table (
  preparation_id uuid, hoitf_number text, branch_id uuid, branch_name text, request_date date,
  delivered_at timestamptz, received_at timestamptz, request_id uuid, stock_inventory_id uuid,
  stock_no text, item_description text, unit_of_measure text, quantity_delivered numeric,
  quantity_received numeric, unit_price numeric, amount_delivered numeric, amount_received numeric,
  receipt_note text, discrepancy_status text, discrepancy_resolution_note text
)
language sql
stable
security definer
set search_path = ''
as $$
  select preparation.id,
         case when number.preparation_id is not null then format('%s-%s', number.hoitf_year, number.hoitf_sequence) end,
         preparation.branch_id, branch.name, preparation.request_date,
         request.delivered_at, request.received_at, request.id, request.stock_inventory_id,
         stock.stock_no, stock.item_description, stock.unit_of_measure,
         request.quantity_delivered, request.quantity_received, price.unit_price,
         round(price.unit_price * request.quantity_delivered, 2),
         round(price.unit_price * request.quantity_received, 2),
         request.receipt_note, request.discrepancy_status, request.discrepancy_resolution_note
  from public.tafi_stock_request_preparations as preparation
  join public.branch as branch on branch.id = preparation.branch_id
  join public.branch_stock_requests as request
    on request.preparation_id = preparation.id
    and request.status in ('delivered', 'received')
  join public.tafi_stock_inventory as stock on stock.id = request.stock_inventory_id
  left join public.tafi_admin_hoitf_numbers as number on number.preparation_id = preparation.id
  left join lateral (
    select case when count(item.id) > 0 and count(item.unit_price) = count(item.id)
                then round(sum(item.quantity * item.unit_price) / nullif(sum(item.quantity), 0), 2) end as unit_price
    from public.tafi_stock_request_preparation_items as item
    where item.preparation_id = preparation.id
      and item.stock_inventory_id = request.stock_inventory_id
  ) as price on true
  where preparation.status = 'delivered'
    and (p_branch_id is null or preparation.branch_id = p_branch_id)
  order by request.delivered_at desc, preparation.id, stock.stock_no, request.id;
$$;

revoke all on function private.stock_delivery_records(uuid) from public, anon, authenticated;

create function public.branch_admin_list_stock_deliveries(p_session_token uuid)
returns table (
  preparation_id uuid, hoitf_number text, branch_id uuid, branch_name text, request_date date,
  delivered_at timestamptz, received_at timestamptz, request_id uuid, stock_inventory_id uuid,
  stock_no text, item_description text, unit_of_measure text, quantity_delivered numeric,
  quantity_received numeric, unit_price numeric, amount_delivered numeric, amount_received numeric,
  receipt_note text, discrepancy_status text, discrepancy_resolution_note text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select branch_admin.branch_id
  into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as branch_admin
    on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
  return query select * from private.stock_delivery_records(v_branch_id);
end;
$$;

create function public.accountant_list_stock_deliveries(p_session_token uuid)
returns table (
  preparation_id uuid, hoitf_number text, branch_id uuid, branch_name text, request_date date,
  delivered_at timestamptz, received_at timestamptz, request_id uuid, stock_inventory_id uuid,
  stock_no text, item_description text, unit_of_measure text, quantity_delivered numeric,
  quantity_received numeric, unit_price numeric, amount_delivered numeric, amount_received numeric,
  receipt_note text, discrepancy_status text, discrepancy_resolution_note text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.accountant_session as accountant_session
    where accountant_session.session_token = p_session_token
      and accountant_session.expires_at > now()
  ) then
    raise exception 'Accountant session is invalid or expired' using errcode = '28000';
  end if;
  return query select * from private.stock_delivery_records(null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Access: signed-in users only; each function checks its own role session.
-- ---------------------------------------------------------------------------------------------

do $$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.tafi_admin_review_stock_requests(uuid, jsonb)'::regprocedure,
    'public.tafi_admin_start_stock_request_preparation(uuid, uuid[])'::regprocedure,
    'public.branch_admin_confirm_stock_delivery(uuid, uuid, jsonb)'::regprocedure,
    'public.tafi_admin_resolve_stock_delivery_discrepancy(uuid, uuid, text, text)'::regprocedure,
    'public.branch_admin_list_stock_requests(uuid)'::regprocedure,
    'public.tafi_admin_list_stock_requests(uuid)'::regprocedure,
    'public.branch_admin_list_stock_deliveries(uuid)'::regprocedure,
    'public.accountant_list_stock_deliveries(uuid)'::regprocedure
  ]
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

revoke all on function private.branch_stock_request_keep_original_quantity() from public, anon, authenticated;
