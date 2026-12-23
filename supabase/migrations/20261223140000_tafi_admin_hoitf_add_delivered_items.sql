-- TAFI Admin: add items to a delivered HOITF.
--
-- Sometimes items go out with a delivery that are not on its Head Office Inventory Transfer Form.
-- The TAFI Admin can now add such an item to the delivered HOITF afterwards. Adding it:
--   * takes the quantity out of TAFI stock, oldest batch first (FIFO), as a delivery of this
--     HOITF, so the TAFI stock card, stock-out records and available stock all show it;
--   * puts the item on the HOITF (screen and PDF), priced at the exact cost of the batches used;
--   * records it for the branch as delivered and already received (the items are at the branch),
--     so it shows in the delivery records of the TAFI Admin, Accountant and Branch Admin;
--   * adds the quantity to the branch's inventory and its stock card.
-- An added line can be removed again (a mistake), which reverses all of that, as long as the
-- branch still has the quantity on hand.
--
-- Only items that are not on the HOITF yet can be added: a stock item already on it has its own
-- request and pricing, which an extra line would mix up.

alter table public.tafi_stock_request_preparation_items
  add column if not exists added_after_delivery_at timestamptz,
  add column if not exists added_by_tafi_admin_id uuid references public.tafi_admin (id) on delete set null,
  add column if not exists added_note text;

-- A request line created by such an addition: received on the branch's behalf by the TAFI Admin.
alter table public.branch_stock_requests
  add column if not exists hoitf_added_by_tafi_admin_id uuid references public.tafi_admin (id) on delete set null;

alter table public.branch_stock_requests
  drop constraint branch_stock_requests_delivery_receipt_check;
alter table public.branch_stock_requests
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
      and received_at is not null
      and (received_by_branch_admin_id is not null or hoitf_added_by_tafi_admin_id is not null)
    )
  );

-- ---- Add a delivered item to a delivered HOITF ---------------------------------------------------
-- Worker (private): p_admin is the TAFI Admin doing it; the public function below checks the session.
create or replace function private.hoitf_add_delivered_item(
  p_admin uuid,
  p_preparation_id uuid,
  p_barcode text,
  p_quantity bigint,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := p_admin;
  v_barcode text := nullif(btrim(p_barcode), '');
  v_note text := nullif(btrim(p_note), '');
  v_preparation public.tafi_stock_request_preparations%rowtype;
  v_branch_name text;
  v_scan record;
  v_cost numeric;
  v_request_id uuid;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity > 99999999999 then
    raise exception 'The quantity must be a whole number greater than zero.';
  end if;
  if v_barcode is null then
    raise exception 'Choose the barcode of the delivered item.';
  end if;

  select * into v_preparation
  from public.tafi_stock_request_preparations as preparation
  where preparation.id = p_preparation_id
  for update;
  if not found then
    raise exception 'This HOITF was not found.';
  end if;
  if v_preparation.status <> 'delivered' then
    raise exception 'This HOITF is still being prepared: add the item in its preparation instead.';
  end if;

  select btrim(branch.name) into v_branch_name
  from public.branch as branch
  where branch.id = v_preparation.branch_id;
  if nullif(v_branch_name, '') is null then
    raise exception 'The branch of this HOITF could not be found.';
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
    raise exception 'Barcode % only has % left at TAFI.', v_scan.barcode, v_scan.scan_count;
  end if;

  if exists (
    select 1 from public.tafi_stock_request_preparation_items as item
    where item.preparation_id = p_preparation_id and item.stock_inventory_id = v_scan.stock_inventory_id
  ) or exists (
    select 1 from public.branch_stock_requests as request
    where request.preparation_id = p_preparation_id and request.stock_inventory_id = v_scan.stock_inventory_id
  ) then
    raise exception '% is already on this HOITF.', v_scan.stock_no;
  end if;

  -- TAFI stock: oldest batch first, recorded as a delivery of this HOITF.
  v_cost := private.tafi_batch_consume(
    v_scan.barcode, p_quantity, 'delivery', v_admin, p_preparation_id, v_preparation.branch_id,
    v_branch_name, concat_ws(': ', 'Added to the HOITF after delivery', v_note));

  insert into public.tafi_stock_request_preparation_items (
    preparation_id, stock_inventory_id, barcode, stock_no, category, item_description, unit_of_measure,
    quantity, unit_price, total_cost, added_after_delivery_at, added_by_tafi_admin_id, added_note
  )
  values (
    p_preparation_id, v_scan.stock_inventory_id, v_scan.barcode, v_scan.stock_no, v_scan.category,
    v_scan.item_description, v_scan.unit_of_measure, p_quantity,
    case when v_cost is null then null else round(v_cost / p_quantity, 2) end, v_cost,
    now(), v_admin, v_note
  );

  -- The branch already has these items: delivered with the HOITF and received.
  insert into public.branch_stock_requests (
    branch_id, stock_inventory_id, quantity_requested, quantity_requested_base, quantity_buffer,
    quantity_branch_requested, status, preparation_id, reviewed_at, reviewed_by_tafi_admin_id, review_note,
    quantity_delivered, delivered_at, delivered_by_tafi_admin_id,
    quantity_received, received_at, hoitf_added_by_tafi_admin_id
  )
  values (
    v_preparation.branch_id, v_scan.stock_inventory_id, p_quantity, p_quantity, 0,
    p_quantity, 'received', p_preparation_id, now(), v_admin,
    concat_ws(': ', 'Added to the HOITF after delivery', v_note),
    p_quantity, coalesce(v_preparation.delivered_at, now()), v_admin,
    p_quantity, now(), v_admin
  )
  returning id into v_request_id;

  insert into public.branch_inventory (branch_id, stock_inventory_id, available)
  values (v_preparation.branch_id, v_scan.stock_inventory_id, p_quantity)
  on conflict (branch_id, stock_inventory_id)
  do update set available = public.branch_inventory.available + excluded.available;

  -- Branch stock-in (its trigger adds the line to the branch stock card).
  insert into public.branch_stock_in_record (
    request_id, branch_id, stock_inventory_id, stock_no, item_description, unit_of_measure,
    stock_in_count, per_item_price, total_price, date
  )
  values (
    v_request_id, v_preparation.branch_id, v_scan.stock_inventory_id, v_scan.stock_no,
    v_scan.item_description, v_scan.unit_of_measure, p_quantity, v_cost / p_quantity, v_cost, v_today
  );

  return v_request_id;
end;
$$;

-- ---- Remove a line that was added after delivery (reverses everything above) -------------------
create or replace function private.hoitf_remove_added_item(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.tafi_stock_request_preparation_items%rowtype;
  v_request public.branch_stock_requests%rowtype;
  v_available numeric;
  v_movement record;
begin
  select * into v_item
  from public.tafi_stock_request_preparation_items as item
  where item.id = p_item_id
  for update;
  if not found then
    raise exception 'This HOITF line was not found.';
  end if;
  if v_item.added_after_delivery_at is null then
    raise exception 'Only lines added after delivery can be removed from a HOITF.';
  end if;

  select * into v_request
  from public.branch_stock_requests as request
  where request.preparation_id = v_item.preparation_id
    and request.stock_inventory_id = v_item.stock_inventory_id
    and request.hoitf_added_by_tafi_admin_id is not null
  for update;
  if not found then
    raise exception 'The branch record of this added line was not found.';
  end if;

  select inventory.available into v_available
  from public.branch_inventory as inventory
  where inventory.branch_id = v_request.branch_id
    and inventory.stock_inventory_id = v_request.stock_inventory_id
  for update;
  if coalesce(v_available, 0) < v_request.quantity_received then
    raise exception 'The branch only has % of this item left, so the line cannot be removed. Correct the branch count instead.',
      coalesce(v_available, 0);
  end if;

  -- Put the stock back into the same TAFI batches it came from.
  for v_movement in
    select m.id, m.batch_id, m.quantity
    from public.tafi_stock_batch_movement as m
    where m.preparation_id = v_item.preparation_id
      and m.barcode = v_item.barcode
      and m.movement_type = 'delivery'
    order by m.batch_id
    for update
  loop
    update public.tafi_stock_batch
    set quantity_remaining = quantity_remaining + v_movement.quantity
    where id = v_movement.batch_id;
    delete from public.tafi_stock_batch_movement where id = v_movement.id;
  end loop;

  update public.branch_inventory
  set available = available - v_request.quantity_received
  where branch_id = v_request.branch_id
    and stock_inventory_id = v_request.stock_inventory_id;

  delete from public.branch_stock_in_record where request_id = v_request.id;
  delete from public.branch_stock_requests where id = v_request.id;
  delete from public.tafi_stock_request_preparation_items where id = v_item.id;
end;
$$;

revoke all on function private.hoitf_add_delivered_item(uuid, uuid, text, bigint, text) from public, anon, authenticated;
revoke all on function private.hoitf_remove_added_item(uuid) from public, anon, authenticated;

create or replace function public.tafi_admin_add_hoitf_delivered_item(
  p_session_token uuid, p_preparation_id uuid, p_barcode text, p_quantity bigint, p_note text default null)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select private.hoitf_add_delivered_item(
    private.tafi_admin_id_for(p_session_token), p_preparation_id, p_barcode, p_quantity, p_note);
$$;

create or replace function public.tafi_admin_remove_hoitf_added_item(p_session_token uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  perform private.hoitf_remove_added_item(p_item_id);
end;
$$;

revoke all on function public.tafi_admin_add_hoitf_delivered_item(uuid, uuid, text, bigint, text) from public, anon;
revoke all on function public.tafi_admin_remove_hoitf_added_item(uuid, uuid) from public, anon;
grant execute on function public.tafi_admin_add_hoitf_delivered_item(uuid, uuid, text, bigint, text) to authenticated;
grant execute on function public.tafi_admin_remove_hoitf_added_item(uuid, uuid) to authenticated;

-- ---- HOITF list: each line's id and whether it was added after delivery ---------------------------
drop function public.tafi_admin_list_hoitf_numbers(uuid);
create function public.tafi_admin_list_hoitf_numbers(p_session_token uuid)
returns table (
  preparation_id uuid, hoitf_number text, branch_name text, request_date date, status text,
  assigned_at timestamptz, stock_no text, category text, item_description text, unit_of_measure text,
  quantity bigint, unit_price numeric, barcode text, item_id uuid, added_after_delivery_at timestamptz,
  added_note text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);

  return query
  select number.preparation_id,
         format('%s-%s', number.hoitf_year, number.hoitf_sequence),
         branch.name,
         preparation.request_date,
         preparation.status,
         number.assigned_at,
         item.stock_no,
         item.category,
         item.item_description,
         item.unit_of_measure,
         item.quantity,
         item.unit_price,
         item.barcode,
         item.id,
         item.added_after_delivery_at,
         item.added_note
  from public.tafi_admin_hoitf_numbers as number
  join public.tafi_stock_request_preparations as preparation
    on preparation.id = number.preparation_id
  join public.branch as branch
    on branch.id = preparation.branch_id
  left join public.tafi_stock_request_preparation_items as item
    on item.preparation_id = number.preparation_id
  order by number.assigned_at, number.hoitf_year, number.hoitf_sequence,
           item.added_after_delivery_at nulls first, item.stock_no, item.barcode;
end;
$$;
revoke all on function public.tafi_admin_list_hoitf_numbers(uuid) from public, anon;
grant execute on function public.tafi_admin_list_hoitf_numbers(uuid) to authenticated;
