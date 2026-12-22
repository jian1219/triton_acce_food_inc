-- Batch prices are the Accountant's job.
--
-- TAFI Admin receives stock with quantity and DR only; the Accountant sets (finalizes) the price
-- of every batch. TAFI Admin can still see prices but can no longer set or change them.
-- Each batch keeps who priced it and when.
-- When a batch gets its price after part of it was already delivered, the delivered lines that
-- had no cost yet get it now, and so do the branch stock-in records that were still without a
-- price. A cost the branch already received with a price is not changed.

alter table public.tafi_stock_batch
  add column if not exists priced_at timestamptz,
  add column if not exists priced_by_accountant_id uuid references public.accountant (id) on delete set null;

create or replace function private.accountant_id_for(p_session_token uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select s.accountant_id into v_id
  from public.accountant_session s
  where s.session_token = p_session_token and s.expires_at > now();
  if v_id is null then
    raise exception 'Accountant session is invalid or expired' using errcode = '28000';
  end if;
  return v_id;
end;
$$;
revoke all on function private.accountant_id_for(uuid) from public, anon, authenticated;

-- Fill in delivered lines (and branch stock-in records still without a price) from batch costs.
create or replace function private.tafi_batch_fill_delivery_costs(p_batch_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line record;
  v_total numeric;
  v_request record;
begin
  for v_line in
    select distinct m.preparation_id, m.barcode
    from public.tafi_stock_batch_movement m
    where m.batch_id = p_batch_id and m.preparation_id is not null
  loop
    select case when count(*) = count(m.total_cost) then sum(m.total_cost) end into v_total
    from public.tafi_stock_batch_movement m
    where m.preparation_id = v_line.preparation_id and m.barcode = v_line.barcode;

    update public.tafi_stock_request_preparation_items i
    set total_cost = v_total,
        unit_price = case when v_total is null then null else round(v_total / nullif(i.quantity, 0), 2) end,
        updated_at = now()
    where i.preparation_id = v_line.preparation_id and i.barcode = v_line.barcode;

    for v_request in
      select r.id, r.quantity_delivered, item_totals.total
      from public.branch_stock_requests r
      join lateral (
        select case when count(*) > 0 and count(coalesce(i.total_cost, i.unit_price)) = count(*)
                    then sum(coalesce(i.total_cost, i.quantity * i.unit_price)) end as total
        from public.tafi_stock_request_preparation_items i
        where i.preparation_id = r.preparation_id and i.stock_inventory_id = r.stock_inventory_id
      ) item_totals on true
      where r.preparation_id = v_line.preparation_id
        and r.stock_inventory_id in (select i.stock_inventory_id from public.tafi_stock_request_preparation_items i
                                     where i.preparation_id = v_line.preparation_id and i.barcode = v_line.barcode)
    loop
      if v_request.total is not null and coalesce(v_request.quantity_delivered, 0) > 0 then
        update public.branch_stock_in_record rec
        set per_item_price = v_request.total / v_request.quantity_delivered,
            total_price = case when rec.stock_in_count = v_request.quantity_delivered then v_request.total
                               else round(v_request.total / v_request.quantity_delivered * rec.stock_in_count, 2) end
        where rec.request_id = v_request.id and rec.total_price is null;
      end if;
    end loop;
  end loop;
end;
$$;
revoke all on function private.tafi_batch_fill_delivery_costs(bigint) from public, anon, authenticated;

-- The Accountant finalizes the price of one batch.
create or replace function public.accountant_set_stock_batch_cost(p_session_token uuid, p_batch_id bigint, p_unit_cost numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_accountant uuid := private.accountant_id_for(p_session_token);
begin
  if p_unit_cost is null or p_unit_cost < 0 or p_unit_cost > 9999999999.99 or p_unit_cost <> round(p_unit_cost, 2) then
    raise exception 'Price per item must be zero or more, with at most two decimals.';
  end if;
  update public.tafi_stock_batch
  set unit_cost = p_unit_cost, priced_at = now(), priced_by_accountant_id = v_accountant
  where id = p_batch_id;
  if not found then
    raise exception 'The batch was not found.';
  end if;
  update public.tafi_stock_batch_movement m
  set unit_cost = p_unit_cost, total_cost = round(m.quantity * p_unit_cost, 2)
  where m.batch_id = p_batch_id;
  perform private.tafi_batch_fill_delivery_costs(p_batch_id);
end;
$$;

-- Batch list, now with who priced each batch and when (TAFI Admin and Accountant).
create or replace function private.tafi_stock_batches(p_include_empty boolean)
returns table (batch_id bigint, batch_no text, barcode text, stock_no text, item_description text, unit_of_measure text,
  received_at timestamptz, quantity_in bigint, quantity_remaining bigint, unit_cost numeric, total_cost numeric,
  remaining_value numeric, reference text, note text, source text, fifo_order integer, received_by text,
  priced_at timestamptz, priced_by text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, private.tafi_batch_label(b.id), b.barcode, b.stock_no, b.item_description, b.unit_of_measure,
         b.received_at, b.quantity_in, b.quantity_remaining, b.unit_cost, round(b.quantity_in * b.unit_cost, 2),
         round(b.quantity_remaining * b.unit_cost, 2), b.reference, b.note, b.source,
         case when b.quantity_remaining > 0 then
           (row_number() over (partition by b.barcode, (b.quantity_remaining > 0) order by b.received_at, b.id))::integer
         end,
         a.name, b.priced_at, acc.name
  from public.tafi_stock_batch b
  left join public.tafi_admin a on a.id = b.received_by_tafi_admin_id
  left join public.accountant acc on acc.id = b.priced_by_accountant_id
  where p_include_empty or b.quantity_remaining > 0
  order by b.stock_no, b.barcode, b.received_at, b.id
$$;
revoke all on function private.tafi_stock_batches(boolean) from public, anon, authenticated;

drop function if exists public.tafi_admin_list_stock_batches(uuid, boolean);
create function public.tafi_admin_list_stock_batches(p_session_token uuid, p_include_empty boolean default true)
returns table (batch_id bigint, batch_no text, barcode text, stock_no text, item_description text, unit_of_measure text,
  received_at timestamptz, quantity_in bigint, quantity_remaining bigint, unit_cost numeric, total_cost numeric,
  remaining_value numeric, reference text, note text, source text, fifo_order integer, received_by text,
  priced_at timestamptz, priced_by text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  return query select * from private.tafi_stock_batches(p_include_empty);
end;
$$;

create or replace function public.accountant_list_stock_batches(p_session_token uuid, p_include_empty boolean default true)
returns table (batch_id bigint, batch_no text, barcode text, stock_no text, item_description text, unit_of_measure text,
  received_at timestamptz, quantity_in bigint, quantity_remaining bigint, unit_cost numeric, total_cost numeric,
  remaining_value numeric, reference text, note text, source text, fifo_order integer, received_by text,
  priced_at timestamptz, priced_by text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.accountant_id_for(p_session_token);
  return query select * from private.tafi_stock_batches(p_include_empty);
end;
$$;

-- TAFI Admin no longer sets prices: receiving takes no price, and the price editors are closed.
create or replace function public.tafi_admin_receive_stock(
  p_session_token uuid, p_barcode text, p_quantity bigint, p_unit_cost numeric,
  p_reference text default null, p_note text default null, p_stock_inventory_id uuid default null)
returns table (batch_id bigint, batch_no text, barcode text, stock_no text, item_description text,
  quantity_in bigint, unit_cost numeric, received_at timestamptz, barcode_remaining bigint)
language plpgsql
security definer
set search_path = ''
as $$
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
  if p_unit_cost is not null then
    raise exception 'Prices are set by the Accountant. Receive the stock without a price.';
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
     reference, note, source, received_by_tafi_admin_id)
  values (v_scan.barcode, v_scan.stock_no, v_scan.item_description, v_scan.unit_of_measure, p_quantity, p_quantity,
    p_unit_cost, nullif(btrim(p_reference), ''), nullif(btrim(p_note), ''), 'receive', v_admin)
  returning * into v_batch;

  return query
  select v_batch.id, private.tafi_batch_label(v_batch.id), v_batch.barcode, v_batch.stock_no, v_batch.item_description,
         v_batch.quantity_in, v_batch.unit_cost, v_batch.received_at,
         (select s.scan_count from public.tafi_admin_stock_in_scans s where s.barcode = v_batch.barcode);
end;
$$;

revoke all on function public.tafi_admin_set_stock_batch_cost(uuid, bigint, numeric) from public, anon, authenticated;
revoke all on function public.tafi_admin_update_stock_in_scan_total_price(uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.tafi_admin_update_stock_in_scan_prices_by_stock_no(uuid, text, numeric) from public, anon, authenticated;

grant execute on function public.tafi_admin_list_stock_batches(uuid, boolean) to authenticated;
grant execute on function public.accountant_list_stock_batches(uuid, boolean) to authenticated;
grant execute on function public.accountant_set_stock_batch_cost(uuid, bigint, numeric) to authenticated;
revoke all on function public.tafi_admin_list_stock_batches(uuid, boolean) from public, anon;
revoke all on function public.accountant_list_stock_batches(uuid, boolean) from public, anon;
revoke all on function public.accountant_set_stock_batch_cost(uuid, bigint, numeric) from public, anon;
