-- Super Admin > Inventory editor: correct any inventory detail, including quantities.
--
--   * Inventory items (TRITON inventory information): stock no., category, description, unit,
--     supplier, shown to branches, branches can request. A new stock no. / description / unit is
--     carried to TAFI stock (foreign key cascade), its barcodes and its batches, so the stock card
--     keeps the item's history.
--   * TAFI stock: re-order level and the manual (non-barcode) quantity of each stock item.
--   * TAFI barcodes: the count of a barcode. As in Barcode Inventory, a count correction is kept on
--     the stock card: more adds an adjustment batch at the latest price, less takes the difference
--     out oldest batch first. Batches: price per item, DR/reference and note.
--   * Branch inventory: available quantity and re-order level of any branch item, and the details
--     of branch-only (local) items.
--
-- Every change is written to the audit log (app_audit_log) with the old and new values.

-- ---------------------------------------------------------------------------------------------
-- Inventory items
-- ---------------------------------------------------------------------------------------------

create or replace function public.sa_list_inventory_items()
returns table (
  inventory_id uuid, stock_no text, category text, item_description text, unit_of_measure text, supplier text,
  is_visible_to_branches boolean, is_requestable boolean,
  stock_inventory_id uuid, available numeric, manual_available numeric, re_order_level numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select i.id, i.stock_no, i.category, i.item_description, i.unit_of_measure, i.supplier,
         i.is_visible_to_branches, i.is_requestable,
         s.id, s.available, s.manual_available, s.re_order_level
  from public.inventory_information i
  left join public.tafi_stock_inventory s on s.inventory_id = i.id
  order by i.stock_no, i.item_description;
end;
$$;

create or replace function public.sa_update_inventory_item(
  p_inventory_id uuid, p_stock_no text, p_category text, p_item_description text, p_unit_of_measure text,
  p_supplier text, p_is_visible_to_branches boolean, p_is_requestable boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.inventory_information%rowtype;
  v_stock_no text := btrim(p_stock_no);
  v_description text := btrim(p_item_description);
  v_unit text := btrim(p_unit_of_measure);
begin
  perform private.require_super_admin();
  if p_inventory_id is null
    or nullif(v_stock_no, '') is null
    or nullif(btrim(p_category), '') is null
    or nullif(v_description, '') is null
    or nullif(v_unit, '') is null
    or nullif(btrim(p_supplier), '') is null then
    raise exception 'Stock number, category, item description, unit of measure, and supplier are required';
  end if;

  select * into v_old from public.inventory_information i where i.id = p_inventory_id for update;
  if not found then
    raise exception 'The inventory item does not exist.';
  end if;

  if v_stock_no is distinct from v_old.stock_no and exists (
    select 1 from public.inventory_information o where o.stock_no = v_stock_no and o.id <> p_inventory_id
  ) then
    raise exception 'The stock number is already assigned to another inventory item.';
  end if;

  update public.inventory_information
  set stock_no = v_stock_no,
      category = btrim(p_category),
      item_description = v_description,
      unit_of_measure = v_unit,
      supplier = btrim(p_supplier),
      is_visible_to_branches = coalesce(p_is_visible_to_branches, is_visible_to_branches),
      is_requestable = coalesce(p_is_requestable, is_requestable)
  where id = p_inventory_id;

  if (v_stock_no, v_description, v_unit) is distinct from (v_old.stock_no, v_old.item_description, v_old.unit_of_measure) then
    update public.tafi_admin_stock_in_scans as barcode
    set stock_no = v_stock_no, item_description = v_description, unit_of_measure = v_unit, updated_at = now()
    where barcode.stock_no = v_old.stock_no;

    update public.tafi_stock_batch as batch
    set stock_no = v_stock_no, item_description = v_description, unit_of_measure = v_unit
    where batch.stock_no = v_old.stock_no;

    update public.tafi_stock_batch_movement as movement
    set stock_no = v_stock_no
    where movement.stock_no = v_old.stock_no;
  end if;

  perform private.audit('inventory_item_updated', p_inventory_id, v_stock_no, jsonb_build_object(
    'before', jsonb_build_object('stock_no', v_old.stock_no, 'category', v_old.category,
      'item_description', v_old.item_description, 'unit_of_measure', v_old.unit_of_measure, 'supplier', v_old.supplier,
      'is_visible_to_branches', v_old.is_visible_to_branches, 'is_requestable', v_old.is_requestable),
    'after', jsonb_build_object('stock_no', v_stock_no, 'category', btrim(p_category),
      'item_description', v_description, 'unit_of_measure', v_unit, 'supplier', btrim(p_supplier),
      'is_visible_to_branches', p_is_visible_to_branches, 'is_requestable', p_is_requestable)));
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- TAFI stock (manual quantity and re-order level)
-- ---------------------------------------------------------------------------------------------

create or replace function public.sa_update_tafi_stock_levels(
  p_stock_inventory_id uuid, p_manual_available numeric, p_re_order_level numeric
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.tafi_stock_inventory%rowtype;
begin
  perform private.require_super_admin();
  if p_manual_available is null or p_manual_available < 0 or p_manual_available <> trunc(p_manual_available) then
    raise exception 'The manual quantity must be a whole number, zero or more.';
  end if;
  if p_re_order_level is null or p_re_order_level < 0 then
    raise exception 'The re-order level must be zero or more.';
  end if;

  select * into v_old from public.tafi_stock_inventory s where s.id = p_stock_inventory_id for update;
  if not found then
    raise exception 'The TAFI stock item does not exist.';
  end if;

  update public.tafi_stock_inventory
  set manual_available = p_manual_available, re_order_level = p_re_order_level
  where id = p_stock_inventory_id;

  perform private.audit('tafi_stock_levels_updated', p_stock_inventory_id, v_old.stock_no, jsonb_build_object(
    'before', jsonb_build_object('manual_available', v_old.manual_available, 're_order_level', v_old.re_order_level),
    'after', jsonb_build_object('manual_available', p_manual_available, 're_order_level', p_re_order_level)));
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- TAFI barcodes and batches
-- ---------------------------------------------------------------------------------------------

create or replace function public.sa_list_tafi_barcodes()
returns table (barcode text, stock_no text, item_description text, unit_of_measure text, scan_count bigint, price numeric, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select s.barcode, s.stock_no, s.item_description, s.unit_of_measure, s.scan_count, s.price, s.updated_at
  from public.tafi_admin_stock_in_scans s
  order by s.stock_no, s.barcode;
end;
$$;

-- Same correction as Barcode Inventory's count edit; it shows on the stock card.
create or replace function public.sa_set_tafi_barcode_count(p_barcode text, p_count bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_barcode text := nullif(btrim(p_barcode), '');
  v_scan public.tafi_admin_stock_in_scans;
  v_current bigint;
  v_note constant text := 'Count corrected by Super Admin';
begin
  perform private.require_super_admin();
  if v_barcode is null then
    raise exception 'A barcode is required.';
  end if;
  if p_count is null or p_count < 0 or p_count > 99999999999 then
    raise exception 'The count must be a whole number from 0 to 99,999,999,999.';
  end if;
  select * into v_scan from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode for update;
  if not found then
    raise exception 'The barcode was not found.';
  end if;
  select coalesce(sum(b.quantity_remaining), 0) into v_current from public.tafi_stock_batch b where b.barcode = v_barcode;
  if p_count > v_current then
    insert into public.tafi_stock_batch
      (barcode, stock_no, item_description, unit_of_measure, quantity_in, quantity_remaining, unit_cost, note, source)
    values (v_scan.barcode, v_scan.stock_no, v_scan.item_description, v_scan.unit_of_measure,
      p_count - v_current, p_count - v_current,
      (select b.unit_cost from public.tafi_stock_batch b where b.barcode = v_barcode order by b.received_at desc, b.id desc limit 1),
      v_note, 'adjustment');
  elsif p_count < v_current then
    perform private.tafi_batch_consume(v_barcode, v_current - p_count, 'adjustment', null, null, null, '', v_note);
  end if;

  if p_count <> v_current then
    perform private.audit('tafi_barcode_count_corrected', null, v_barcode, jsonb_build_object(
      'stock_no', v_scan.stock_no, 'before', v_current, 'after', p_count));
  end if;
  return p_count;
end;
$$;

create or replace function public.sa_list_tafi_stock_batches(p_barcode text)
returns table (batch_id bigint, batch_no text, received_at timestamptz, quantity_in bigint, quantity_remaining bigint,
  unit_cost numeric, reference text, note text, source text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select b.id, private.tafi_batch_label(b.id), b.received_at, b.quantity_in, b.quantity_remaining,
         b.unit_cost, b.reference, b.note, b.source
  from public.tafi_stock_batch b
  where b.barcode = btrim(p_barcode)
  order by b.received_at, b.id;
end;
$$;

-- Price per item, reference and note of one batch. A new price also re-costs what already went
-- out of that batch (as in TAFI Admin's batch price edit).
create or replace function public.sa_update_tafi_stock_batch(p_batch_id bigint, p_unit_cost numeric, p_reference text, p_note text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.tafi_stock_batch%rowtype;
begin
  perform private.require_super_admin();
  if p_unit_cost is not null and (p_unit_cost < 0 or p_unit_cost > 9999999999.99 or p_unit_cost <> round(p_unit_cost, 2)) then
    raise exception 'Price per item must be zero or more, with at most two decimals.';
  end if;
  select * into v_old from public.tafi_stock_batch b where b.id = p_batch_id for update;
  if not found then
    raise exception 'The batch was not found.';
  end if;

  update public.tafi_stock_batch
  set unit_cost = p_unit_cost, reference = nullif(btrim(p_reference), ''), note = nullif(btrim(p_note), '')
  where id = p_batch_id;

  if p_unit_cost is distinct from v_old.unit_cost then
    update public.tafi_stock_batch_movement m
    set unit_cost = p_unit_cost, total_cost = round(m.quantity * p_unit_cost, 2)
    where m.batch_id = p_batch_id;
  end if;

  perform private.audit('tafi_stock_batch_updated', null, private.tafi_batch_label(p_batch_id), jsonb_build_object(
    'barcode', v_old.barcode,
    'before', jsonb_build_object('unit_cost', v_old.unit_cost, 'reference', v_old.reference, 'note', v_old.note),
    'after', jsonb_build_object('unit_cost', p_unit_cost, 'reference', nullif(btrim(p_reference), ''), 'note', nullif(btrim(p_note), ''))));
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Branch inventory
-- ---------------------------------------------------------------------------------------------

create or replace function public.sa_list_branch_inventory()
returns table (branch_inventory_id uuid, branch_id uuid, branch_name text, is_local boolean, stock_no text, category text,
  item_description text, unit_of_measure text, available numeric, branch_re_order_level numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select bi.id, bi.branch_id, br.name, bi.stock_inventory_id is null,
         coalesce(i.stock_no, bi.local_stock_no), coalesce(i.category, bi.local_category),
         coalesce(i.item_description, bi.local_item_description), coalesce(i.unit_of_measure, bi.local_unit_of_measure),
         bi.available, bi.branch_re_order_level
  from public.branch_inventory bi
  join public.branch br on br.id = bi.branch_id
  left join public.tafi_stock_inventory s on s.id = bi.stock_inventory_id
  left join public.inventory_information i on i.id = s.inventory_id
  order by br.name, 5, 7;
end;
$$;

-- Local details are only used for branch-only items (items from TAFI take them from the catalog).
create or replace function public.sa_update_branch_inventory(
  p_branch_inventory_id uuid, p_available numeric, p_re_order_level numeric,
  p_local_stock_no text default null, p_local_category text default null,
  p_local_item_description text default null, p_local_unit_of_measure text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.branch_inventory%rowtype;
  v_branch_name text;
begin
  perform private.require_super_admin();
  if p_available is null or p_available < 0 or p_available > 99999999999 then
    raise exception 'The available quantity must be zero or more.';
  end if;
  if p_re_order_level is null or p_re_order_level < 0 then
    raise exception 'The re-order level must be zero or more.';
  end if;

  select * into v_old from public.branch_inventory bi where bi.id = p_branch_inventory_id for update;
  if not found then
    raise exception 'The branch inventory item does not exist.';
  end if;
  select br.name into v_branch_name from public.branch br where br.id = v_old.branch_id;

  if v_old.stock_inventory_id is null then
    if nullif(btrim(p_local_stock_no), '') is null or nullif(btrim(p_local_category), '') is null
      or nullif(btrim(p_local_item_description), '') is null or nullif(btrim(p_local_unit_of_measure), '') is null then
      raise exception 'Stock number, category, item description and unit of measure are required.';
    end if;
    if lower(btrim(p_local_stock_no)) <> lower(v_old.local_stock_no) and exists (
      select 1 from public.branch_inventory o
      where o.branch_id = v_old.branch_id and o.stock_inventory_id is null and o.id <> v_old.id
        and lower(o.local_stock_no) = lower(btrim(p_local_stock_no))
    ) then
      raise exception 'This branch already has another item with that stock number.';
    end if;
    update public.branch_inventory
    set available = p_available, branch_re_order_level = p_re_order_level,
        local_stock_no = btrim(p_local_stock_no), local_category = btrim(p_local_category),
        local_item_description = btrim(p_local_item_description), local_unit_of_measure = btrim(p_local_unit_of_measure)
    where id = p_branch_inventory_id;
  else
    update public.branch_inventory
    set available = p_available, branch_re_order_level = p_re_order_level
    where id = p_branch_inventory_id;
  end if;

  perform private.audit('branch_inventory_updated', p_branch_inventory_id, v_branch_name, jsonb_build_object(
    'before', jsonb_build_object('available', v_old.available, 're_order_level', v_old.branch_re_order_level,
      'local_stock_no', v_old.local_stock_no, 'local_category', v_old.local_category,
      'local_item_description', v_old.local_item_description, 'local_unit_of_measure', v_old.local_unit_of_measure),
    'after', jsonb_build_object('available', p_available, 're_order_level', p_re_order_level,
      'local_stock_no', p_local_stock_no, 'local_category', p_local_category,
      'local_item_description', p_local_item_description, 'local_unit_of_measure', p_local_unit_of_measure)));
  return true;
end;
$$;

revoke all on function public.sa_list_inventory_items() from public, anon;
revoke all on function public.sa_update_inventory_item(uuid, text, text, text, text, text, boolean, boolean) from public, anon;
revoke all on function public.sa_update_tafi_stock_levels(uuid, numeric, numeric) from public, anon;
revoke all on function public.sa_list_tafi_barcodes() from public, anon;
revoke all on function public.sa_set_tafi_barcode_count(text, bigint) from public, anon;
revoke all on function public.sa_list_tafi_stock_batches(text) from public, anon;
revoke all on function public.sa_update_tafi_stock_batch(bigint, numeric, text, text) from public, anon;
revoke all on function public.sa_list_branch_inventory() from public, anon;
revoke all on function public.sa_update_branch_inventory(uuid, numeric, numeric, text, text, text, text) from public, anon;
grant execute on function public.sa_list_inventory_items() to authenticated;
grant execute on function public.sa_update_inventory_item(uuid, text, text, text, text, text, boolean, boolean) to authenticated;
grant execute on function public.sa_update_tafi_stock_levels(uuid, numeric, numeric) to authenticated;
grant execute on function public.sa_list_tafi_barcodes() to authenticated;
grant execute on function public.sa_set_tafi_barcode_count(text, bigint) to authenticated;
grant execute on function public.sa_list_tafi_stock_batches(text) to authenticated;
grant execute on function public.sa_update_tafi_stock_batch(bigint, numeric, text, text) to authenticated;
grant execute on function public.sa_list_branch_inventory() to authenticated;
grant execute on function public.sa_update_branch_inventory(uuid, numeric, numeric, text, text, text, text) to authenticated;
