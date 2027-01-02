-- The TAFI Admin can put in the price of a batch too, not only the Accountant: when receiving the stock or later
-- in Batches (FIFO). Both do exactly the same; the list shows who set the price last. The Owner only views
-- (tafi_admin_set_stock_batch_cost is not in the owner_view scope).

alter table public.tafi_stock_batch
  add column priced_by_tafi_admin_id uuid references public.tafi_admin(id) on delete set null;

create function private.set_tafi_batch_cost(p_batch_id bigint, p_unit_cost numeric, p_accountant_id uuid, p_tafi_admin_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if p_unit_cost is null or p_unit_cost < 0 or p_unit_cost > 9999999999.99 or p_unit_cost <> round(p_unit_cost, 2) then
    raise exception 'Price per item must be zero or more, with at most two decimals.';
  end if;
  update public.tafi_stock_batch
  set unit_cost = p_unit_cost, priced_at = now(), priced_by_accountant_id = p_accountant_id, priced_by_tafi_admin_id = p_tafi_admin_id
  where id = p_batch_id;
  if not found then
    raise exception 'The batch was not found.';
  end if;
  update public.tafi_stock_batch_movement m
  set unit_cost = p_unit_cost, total_cost = round(m.quantity * p_unit_cost, 2)
  where m.batch_id = p_batch_id;
  -- Deliveries already sent without a price get it now.
  perform private.tafi_batch_fill_delivery_costs(p_batch_id);
end;
$$;
revoke all on function private.set_tafi_batch_cost(bigint, numeric, uuid, uuid) from public, anon, authenticated;

create or replace function public.accountant_set_stock_batch_cost(p_session_token uuid, p_batch_id bigint, p_unit_cost numeric)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform private.set_tafi_batch_cost(p_batch_id, p_unit_cost, private.accountant_id_for(p_session_token), null);
end;
$$;

create or replace function public.tafi_admin_set_stock_batch_cost(p_session_token uuid, p_batch_id bigint, p_unit_cost numeric)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform private.set_tafi_batch_cost(p_batch_id, p_unit_cost, null, private.tafi_admin_id_for(p_session_token));
end;
$$;
revoke all on function public.tafi_admin_set_stock_batch_cost(uuid, bigint, numeric) from public, anon;
grant execute on function public.tafi_admin_set_stock_batch_cost(uuid, bigint, numeric) to authenticated;

-- "by" shows the Accountant or the TAFI Admin.
CREATE OR REPLACE FUNCTION private.tafi_stock_batches(p_include_empty boolean)
 RETURNS TABLE(batch_id bigint, batch_no text, barcode text, stock_no text, item_description text, unit_of_measure text, received_at timestamp with time zone, quantity_in bigint, quantity_remaining bigint, unit_cost numeric, total_cost numeric, remaining_value numeric, reference text, note text, source text, fifo_order integer, received_by text, priced_at timestamp with time zone, priced_by text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select b.id, private.tafi_batch_label(b.id), b.barcode, b.stock_no, b.item_description, b.unit_of_measure,
         b.received_at, b.quantity_in, b.quantity_remaining, b.unit_cost, round(b.quantity_in * b.unit_cost, 2),
         round(b.quantity_remaining * b.unit_cost, 2), b.reference, b.note, b.source,
         case when b.quantity_remaining > 0 then
           (row_number() over (partition by b.barcode, (b.quantity_remaining > 0) order by b.received_at, b.id))::integer
         end,
         a.name, b.priced_at, coalesce(acc.name, pa.name)
  from public.tafi_stock_batch b
  left join public.tafi_admin a on a.id = b.received_by_tafi_admin_id
  left join public.accountant acc on acc.id = b.priced_by_accountant_id
  left join public.tafi_admin pa on pa.id = b.priced_by_tafi_admin_id
  where p_include_empty or b.quantity_remaining > 0
  order by b.stock_no, b.barcode, b.received_at, b.id
$function$;

-- Receiving stock: the price is optional.
CREATE OR REPLACE FUNCTION public.tafi_admin_receive_stock(p_session_token uuid, p_barcode text, p_quantity bigint, p_unit_cost numeric, p_reference text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_stock_inventory_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(batch_id bigint, batch_no text, barcode text, stock_no text, item_description text, quantity_in bigint, unit_cost numeric, received_at timestamp with time zone, barcode_remaining bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.tafi_admin_id_for(p_session_token);
  v_barcode text := nullif(btrim(p_barcode), '');
  v_scan public.tafi_admin_stock_in_scans;
  v_item_stock_no text;
  v_item_description text;
  v_item_unit text;
  v_batch public.tafi_stock_batch;
begin
  if v_barcode is null then
    raise exception 'A barcode is required.';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 99999999999 then
    raise exception 'Quantity must be a whole number from 1 to 99,999,999,999.';
  end if;
  if p_unit_cost is not null and (p_unit_cost < 0 or p_unit_cost > 9999999999.99 or p_unit_cost <> round(p_unit_cost, 2)) then
    raise exception 'Price per item must be zero or more, with at most two decimals.';
  end if;

  select * into v_scan from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode for update;
  if p_stock_inventory_id is not null then
    select st.stock_no, st.item_description, st.unit_of_measure into v_item_stock_no, v_item_description, v_item_unit
    from public.tafi_stock_inventory st where st.id = p_stock_inventory_id;
    if not found then
      raise exception 'The selected inventory item was not found.';
    end if;
  end if;

  if v_scan.barcode is null then
    if v_item_stock_no is null then
      raise exception 'This barcode is new. Choose the inventory item it belongs to.';
    end if;
    insert into public.tafi_admin_stock_in_scans (barcode, stock_no, item_description, unit_of_measure, scan_count)
    values (v_barcode, v_item_stock_no, v_item_description, v_item_unit, 0)
    returning * into v_scan;
  elsif v_item_stock_no is not null and v_item_stock_no <> v_scan.stock_no then
    raise exception 'This barcode is already linked to % (%).', v_scan.item_description, v_scan.stock_no;
  end if;

  insert into public.tafi_stock_batch
    (barcode, stock_no, item_description, unit_of_measure, quantity_in, quantity_remaining, unit_cost,
     reference, note, source, received_by_tafi_admin_id, priced_at, priced_by_tafi_admin_id)
  values (v_scan.barcode, v_scan.stock_no, v_scan.item_description, v_scan.unit_of_measure, p_quantity, p_quantity,
    p_unit_cost, nullif(btrim(p_reference), ''), nullif(btrim(p_note), ''), 'receive', v_admin,
    case when p_unit_cost is not null then now() end, case when p_unit_cost is not null then v_admin end)
  returning * into v_batch;

  return query
  select v_batch.id, private.tafi_batch_label(v_batch.id), v_batch.barcode, v_batch.stock_no, v_batch.item_description,
         v_batch.quantity_in, v_batch.unit_cost, v_batch.received_at,
         (select s.scan_count from public.tafi_admin_stock_in_scans s where s.barcode = v_batch.barcode);
end;
$function$;

notify pgrst, 'reload schema';
