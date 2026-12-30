-- Auto-prepare takes the oldest stock of an item first (first in, first out), across all its barcodes.
-- Before this it went through the barcodes in number order, so an item with stock under several
-- barcodes could be recorded as sent from the newer one while the older one still had stock.
-- Everything else in the function is unchanged.

CREATE OR REPLACE FUNCTION public.tafi_admin_auto_prepare_stock_request(p_session_token uuid, p_preparation_id uuid, p_excluded_stock_inventory_ids uuid[] DEFAULT ARRAY[]::uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_preparation public.tafi_stock_request_preparations%rowtype;
  v_request_count integer;
  v_stock record;
  v_barcode record;
  v_prepared numeric;
  v_available numeric;
  v_remaining numeric;
  v_barcode_reserved bigint;
  v_barcode_available bigint;
  v_quantity bigint;
  v_shortages text := '';
  v_invalid_prepared_lines text;
  v_added_lines integer := 0;
  v_added_barcodes text[] := array[]::text[];
begin
  if not exists (
    select 1
    from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;

  select preparation.*
  into v_preparation
  from public.tafi_stock_request_preparations as preparation
  where preparation.id = p_preparation_id
  for update;
  if not found or v_preparation.status <> 'preparing' then
    raise exception 'This stock request is no longer being prepared.';
  end if;

  perform request.id
  from public.branch_stock_requests as request
  where request.preparation_id = p_preparation_id
  order by request.stock_inventory_id, request.id
  for update;

  select count(*)::integer
  into v_request_count
  from public.branch_stock_requests as request
  where request.preparation_id = p_preparation_id
    and request.status = 'preparing';
  if v_request_count = 0 then
    raise exception 'There are no pending requests in this preparation.';
  end if;

  perform saved.barcode
  from public.tafi_admin_stock_in_scans as saved
  where exists (
    select 1
    from public.branch_stock_requests as request
    join public.tafi_stock_inventory as stock
      on stock.id = request.stock_inventory_id
    where request.preparation_id = p_preparation_id
      and request.status = 'preparing'
      and stock.stock_no = saved.stock_no
      and stock.item_description = saved.item_description
      and stock.unit_of_measure = saved.unit_of_measure
  )
  order by saved.stock_no, saved.barcode
  for update of saved;

  select string_agg(
    format(
      'stock no. %s, barcode %s (prepared %s, available %s)',
      item.stock_no,
      item.barcode,
      item.quantity,
      coalesce(saved.scan_count, 0)
    ),
    '; ' order by item.stock_no, item.barcode
  )
  into v_invalid_prepared_lines
  from public.tafi_stock_request_preparation_items as item
  left join public.tafi_admin_stock_in_scans as saved
    on saved.barcode = item.barcode
  left join public.tafi_stock_inventory as stock
    on stock.id = item.stock_inventory_id
  where item.preparation_id = p_preparation_id
    and (
      saved.barcode is null
      or saved.stock_no is distinct from item.stock_no
      or stock.stock_no is distinct from item.stock_no
      or stock.item_description is distinct from item.item_description
      or stock.unit_of_measure is distinct from item.unit_of_measure
      or saved.item_description is distinct from item.item_description
      or saved.unit_of_measure is distinct from item.unit_of_measure
      or saved.scan_count < item.quantity
    );

  if v_invalid_prepared_lines is not null then
    raise exception 'Prepared barcode line(s) are invalid or exceed current barcode balance: %. Remove or replace the affected line(s) before auto-preparing.', v_invalid_prepared_lines;
  end if;

  for v_stock in
    select request.stock_inventory_id,
           stock.stock_no,
           stock.item_description,
           stock.unit_of_measure,
           sum(request.quantity_requested)::numeric as requested_quantity
    from public.branch_stock_requests as request
    join public.tafi_stock_inventory as stock
      on stock.id = request.stock_inventory_id
    where request.preparation_id = p_preparation_id
      and request.status = 'preparing'
    group by request.stock_inventory_id, stock.stock_no,
             stock.item_description, stock.unit_of_measure
    order by stock.stock_no, request.stock_inventory_id
  loop
    if v_stock.stock_inventory_id = any(
      coalesce(p_excluded_stock_inventory_ids, array[]::uuid[])
    ) then
      continue;
    end if;

    if v_stock.requested_quantity <> trunc(v_stock.requested_quantity) then
      raise exception 'Requested quantity for stock no. % is not a whole number.', v_stock.stock_no;
    end if;

    select coalesce(sum(item.quantity), 0)::numeric
    into v_prepared
    from public.tafi_stock_request_preparation_items as item
    where item.preparation_id = p_preparation_id
      and item.stock_inventory_id = v_stock.stock_inventory_id;

    if v_prepared > v_stock.requested_quantity then
      raise exception 'Prepared quantity already exceeds the request for stock no. %.', v_stock.stock_no;
    end if;

    v_remaining := v_stock.requested_quantity - v_prepared;
    select coalesce(sum(saved.scan_count), 0)::numeric
    into v_available
    from public.tafi_admin_stock_in_scans as saved
    where saved.stock_no = v_stock.stock_no
      and saved.item_description = v_stock.item_description
      and saved.unit_of_measure = v_stock.unit_of_measure;

    if v_available - v_prepared < v_remaining then
      v_shortages := concat_ws(
        '; ',
        nullif(v_shortages, ''),
        format(
          '%s (need %s more, available %s)',
          v_stock.stock_no,
          v_remaining,
          greatest(v_available - v_prepared, 0)
        )
      );
    end if;
  end loop;

  if v_shortages <> '' then
    raise exception 'Insufficient barcode inventory: %.', v_shortages;
  end if;

  update public.tafi_stock_request_preparation_items as item
  set unit_price = saved.price,
      updated_at = now()
  from public.tafi_admin_stock_in_scans as saved
  where item.preparation_id = p_preparation_id
    and item.barcode = saved.barcode
    and saved.price is not null
    and item.unit_price is distinct from saved.price;

  for v_stock in
    select request.stock_inventory_id,
           stock.stock_no,
           sum(request.quantity_requested)::numeric as requested_quantity
    from public.branch_stock_requests as request
    join public.tafi_stock_inventory as stock
      on stock.id = request.stock_inventory_id
    where request.preparation_id = p_preparation_id
      and request.status = 'preparing'
    group by request.stock_inventory_id, stock.stock_no
    order by stock.stock_no, request.stock_inventory_id
  loop
    if v_stock.stock_inventory_id = any(
      coalesce(p_excluded_stock_inventory_ids, array[]::uuid[])
    ) then
      continue;
    end if;

    select coalesce(sum(item.quantity), 0)::numeric
    into v_prepared
    from public.tafi_stock_request_preparation_items as item
    where item.preparation_id = p_preparation_id
      and item.stock_inventory_id = v_stock.stock_inventory_id;
    v_remaining := v_stock.requested_quantity - v_prepared;

    if v_remaining = 0 then
      continue;
    end if;

    for v_barcode in
      -- Oldest batch first, across every barcode of the item. stock_so_far is this barcode's stock
      -- up to and including the batch. The barcodes were locked above.
      select saved.barcode,
             batch.stock_so_far,
             saved.price,
             inventory.category,
             stock.item_description,
             stock.unit_of_measure
      from public.tafi_admin_stock_in_scans as saved
      join public.tafi_stock_inventory as stock
        on stock.id = v_stock.stock_inventory_id
        and stock.stock_no = saved.stock_no
        and stock.item_description = saved.item_description
        and stock.unit_of_measure = saved.unit_of_measure
      join public.inventory_information as inventory
        on inventory.id = stock.inventory_id
      join (
        select b.id, b.barcode, b.received_at,
               sum(b.quantity_remaining) over (
                 partition by b.barcode order by b.received_at, b.id
               )::bigint as stock_so_far
        from public.tafi_stock_batch as b
        where b.stock_no = v_stock.stock_no
          and b.quantity_remaining > 0
      ) as batch
        on batch.barcode = saved.barcode
      where saved.scan_count > 0
      order by batch.received_at, batch.id
    loop
      select coalesce(sum(item.quantity), 0)::bigint
      into v_barcode_reserved
      from public.tafi_stock_request_preparation_items as item
      where item.preparation_id = p_preparation_id
        and item.barcode = v_barcode.barcode;

      v_barcode_available := v_barcode.stock_so_far - v_barcode_reserved;
      if v_barcode_available <= 0 then
        continue;
      end if;

      v_quantity := least(v_remaining, v_barcode_available)::bigint;
      insert into public.tafi_stock_request_preparation_items as item (
        preparation_id,
        stock_inventory_id,
        barcode,
        stock_no,
        category,
        item_description,
        unit_of_measure,
        quantity,
        unit_price
      )
      values (
        p_preparation_id,
        v_stock.stock_inventory_id,
        v_barcode.barcode,
        v_stock.stock_no,
        v_barcode.category,
        v_barcode.item_description,
        v_barcode.unit_of_measure,
        v_quantity,
        v_barcode.price
      )
      on conflict (preparation_id, barcode) do update
      set quantity = item.quantity + excluded.quantity,
          unit_price = coalesce(item.unit_price, excluded.unit_price),
          updated_at = now();

      v_remaining := v_remaining - v_quantity;
      if not v_barcode.barcode = any(v_added_barcodes) then
        v_added_barcodes := v_added_barcodes || v_barcode.barcode;
        v_added_lines := v_added_lines + 1;
      end if;
      exit when v_remaining = 0;
    end loop;
  end loop;

  return v_added_lines;
end;
$function$;
