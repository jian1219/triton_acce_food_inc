-- A HOITF without a request cannot be saved (and no item can be added to it later) when the stock that goes out
-- has no price. The whole save is undone: no HOITF number, stock or branch inventory changes.
-- HOITFs made from a branch request stay as they are.

CREATE OR REPLACE FUNCTION private.hoitf_add_delivered_item(p_admin uuid, p_preparation_id uuid, p_barcode text, p_quantity bigint, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    v_branch_name, concat_ws(': ', case when v_preparation.created_without_request then 'Entered by the TAFI Admin, no branch request' else 'Added to the HOITF after delivery' end, v_note));

  -- A HOITF without a request is saved only when every item has a price.
  if v_cost is null and v_preparation.created_without_request then
    raise exception '% (%) has no price yet. Set its price under TAFI Stock Inventory > Batches (FIFO), then save again.',
      v_scan.item_description, v_scan.stock_no;
  end if;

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
    concat_ws(': ', case when v_preparation.created_without_request then 'Entered by the TAFI Admin, no branch request' else 'Added to the HOITF after delivery' end, v_note),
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
$function$;
