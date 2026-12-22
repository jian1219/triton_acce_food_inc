-- TAFI stock batches (lots), first in first out.
--
-- Every stock-in at TAFI is now its own batch: when it was received (date and time), how many,
-- the price per item, the DR/reference and how many are left. Items with the same barcode from
-- different deliveries are no longer mixed: deliveries to branches take the oldest batch first
-- (FIFO), and each batch used is kept as a movement with its own cost. The branch is charged the
-- exact cost of the batches it received. The stock card (TAFI Admin and Accountant) is built from
-- these batches and movements, so its costs and running balance are exact.
--
-- tafi_admin_stock_in_scans stays the per-barcode list the screens use; its scan_count is now the
-- sum of the batches' remaining quantities and its price the cost of the next batch to go out.
-- stock_in_records / stock_out_records (and the monthly summary built from them) are rebuilt from
-- the batches and movements, so they always agree.
-- Before this, a barcode had one price that was copied onto every record, so a new price changed
-- old records too.

create table if not exists public.tafi_stock_batch (
  id bigint generated always as identity primary key,
  barcode text not null references public.tafi_admin_stock_in_scans (barcode) on update cascade on delete restrict,
  stock_no text not null,
  item_description text not null,
  unit_of_measure text not null,
  received_at timestamptz not null default now(),
  quantity_in bigint not null check (quantity_in > 0),
  quantity_remaining bigint not null,
  unit_cost numeric(16,4) check (unit_cost is null or unit_cost >= 0),
  reference text,
  note text,
  source text not null default 'receive' check (source in ('receive', 'scan', 'opening', 'adjustment')),
  received_by_tafi_admin_id uuid references public.tafi_admin (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint tafi_stock_batch_remaining check (quantity_remaining >= 0 and quantity_remaining <= quantity_in)
);
create index if not exists tafi_stock_batch_fifo_idx on public.tafi_stock_batch (barcode, received_at, id);
create index if not exists tafi_stock_batch_stock_no_idx on public.tafi_stock_batch (stock_no);
alter table public.tafi_stock_batch enable row level security;
revoke all on public.tafi_stock_batch from public, anon, authenticated;

create table if not exists public.tafi_stock_batch_movement (
  id bigint generated always as identity primary key,
  batch_id bigint not null references public.tafi_stock_batch (id) on delete cascade,
  barcode text not null,
  stock_no text not null,
  movement_type text not null check (movement_type in ('delivery', 'stock_out', 'adjustment')),
  quantity bigint not null check (quantity > 0),
  unit_cost numeric(16,4),
  total_cost numeric(16,2),
  preparation_id uuid references public.tafi_stock_request_preparations (id) on delete set null,
  branch_id uuid references public.branch (id) on delete set null,
  branch_name text not null default '',
  note text,
  moved_at timestamptz not null default now(),
  moved_by_tafi_admin_id uuid references public.tafi_admin (id) on delete set null
);
create index if not exists tafi_stock_batch_movement_batch_idx on public.tafi_stock_batch_movement (batch_id);
create index if not exists tafi_stock_batch_movement_stock_no_idx on public.tafi_stock_batch_movement (stock_no, moved_at);
create index if not exists tafi_stock_batch_movement_preparation_idx on public.tafi_stock_batch_movement (preparation_id);
alter table public.tafi_stock_batch_movement enable row level security;
revoke all on public.tafi_stock_batch_movement from public, anon, authenticated;

-- The exact cost of a delivered line (sum of the batches it came from); the branch is charged this.
alter table public.tafi_stock_request_preparation_items add column if not exists total_cost numeric(16,2);

-- Records no longer copy the barcode's current price (that rewrote old records' prices).
drop trigger if exists stock_in_records_set_price on public.stock_in_records;
drop trigger if exists stock_out_records_set_price on public.stock_out_records;

create or replace function private.tafi_batch_label(p_id bigint)
returns text language sql immutable set search_path = '' as $$
  select 'B-' || lpad(p_id::text, 6, '0')
$$;

-- Keep the barcode row, the daily stock in/out records and (through their triggers) the monthly
-- summary and TAFI available stock in step with the batches of one barcode.
create or replace function private.tafi_batch_sync(p_barcode text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.tafi_admin_stock_in_scans as scan
  set scan_count = coalesce((select sum(b.quantity_remaining) from public.tafi_stock_batch b where b.barcode = p_barcode), 0),
      -- Price shown for the barcode = cost of the batch that goes out next (oldest with stock).
      price = coalesce(
        (select b.unit_cost from public.tafi_stock_batch b
         where b.barcode = p_barcode and b.quantity_remaining > 0 order by b.received_at, b.id limit 1),
        (select b.unit_cost from public.tafi_stock_batch b
         where b.barcode = p_barcode order by b.received_at desc, b.id desc limit 1)),
      updated_at = now()
  where scan.barcode = p_barcode;

  -- Stock in per day (Manila): all batches of that day; price = exact average, total = exact sum.
  insert into public.stock_in_records as saved
    (barcode, stock_no, item_description, unit_of_measure, stock_in_count, date, price)
  select b.barcode, max(b.stock_no), max(b.item_description), max(b.unit_of_measure), sum(b.quantity_in),
         (b.received_at at time zone 'Asia/Manila')::date,
         -- total_price is computed by the table (price x count), so price is the exact average.
         case when count(b.unit_cost) = count(*) then sum(b.quantity_in * b.unit_cost) / sum(b.quantity_in) end
  from public.tafi_stock_batch b
  where b.barcode = p_barcode
  group by b.barcode, (b.received_at at time zone 'Asia/Manila')::date
  on conflict on constraint stock_in_records_pkey do update
  set stock_no = excluded.stock_no,
      item_description = excluded.item_description,
      unit_of_measure = excluded.unit_of_measure,
      stock_in_count = excluded.stock_in_count,
      price = excluded.price
  where (saved.stock_in_count, saved.price, saved.stock_no)
    is distinct from (excluded.stock_in_count, excluded.price, excluded.stock_no);
  delete from public.stock_in_records as saved
  where saved.barcode = p_barcode
    and not exists (select 1 from public.tafi_stock_batch b
      where b.barcode = p_barcode and (b.received_at at time zone 'Asia/Manila')::date = saved.date);

  -- Stock out per day and branch: the exact cost of the batches used.
  insert into public.stock_out_records as saved
    (barcode, stock_no, item_description, unit_of_measure, stock_out_count, date, branch, price)
  select m.barcode, max(b.stock_no), max(b.item_description), max(b.unit_of_measure), sum(m.quantity),
         (m.moved_at at time zone 'Asia/Manila')::date, m.branch_name,
         case when count(m.total_cost) = count(*) then sum(m.total_cost) / sum(m.quantity) end
  from public.tafi_stock_batch_movement m
  join public.tafi_stock_batch b on b.id = m.batch_id
  where m.barcode = p_barcode
  group by m.barcode, (m.moved_at at time zone 'Asia/Manila')::date, m.branch_name
  on conflict on constraint stock_out_records_pkey do update
  set stock_no = excluded.stock_no,
      item_description = excluded.item_description,
      unit_of_measure = excluded.unit_of_measure,
      stock_out_count = excluded.stock_out_count,
      price = excluded.price
  where (saved.stock_out_count, saved.price, saved.stock_no)
    is distinct from (excluded.stock_out_count, excluded.price, excluded.stock_no);
  delete from public.stock_out_records as saved
  where saved.barcode = p_barcode
    and not exists (select 1 from public.tafi_stock_batch_movement m
      where m.barcode = p_barcode and (m.moved_at at time zone 'Asia/Manila')::date = saved.date
        and m.branch_name = saved.branch);
end;
$$;

create or replace function private.tafi_batch_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.tafi_batch_sync(old.barcode);
    return old;
  end if;
  perform private.tafi_batch_sync(new.barcode);
  if tg_op = 'UPDATE' and old.barcode is distinct from new.barcode then
    perform private.tafi_batch_sync(old.barcode);
  end if;
  return new;
end;
$$;

-- Take p_quantity of a barcode out, oldest batch first. Returns the exact total cost, or null
-- when a batch used has no price yet.
create or replace function private.tafi_batch_consume(
  p_barcode text, p_quantity bigint, p_type text, p_admin_id uuid,
  p_preparation_id uuid default null, p_branch_id uuid default null, p_branch_name text default '',
  p_note text default null)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_left bigint := p_quantity;
  v_take bigint;
  v_total numeric := 0;
  v_unknown boolean := false;
  v_batch record;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'The quantity must be a whole number greater than zero.';
  end if;
  for v_batch in
    select b.id, b.quantity_remaining, b.unit_cost, b.stock_no
    from public.tafi_stock_batch b
    where b.barcode = p_barcode and b.quantity_remaining > 0
    order by b.received_at, b.id
    for update
  loop
    exit when v_left = 0;
    v_take := least(v_batch.quantity_remaining, v_left);
    update public.tafi_stock_batch set quantity_remaining = quantity_remaining - v_take where id = v_batch.id;
    insert into public.tafi_stock_batch_movement
      (batch_id, barcode, stock_no, movement_type, quantity, unit_cost, total_cost,
       preparation_id, branch_id, branch_name, note, moved_by_tafi_admin_id)
    values (v_batch.id, p_barcode, v_batch.stock_no, p_type, v_take, v_batch.unit_cost,
      round(v_take * v_batch.unit_cost, 2), p_preparation_id, p_branch_id, coalesce(p_branch_name, ''), p_note, p_admin_id);
    if v_batch.unit_cost is null then
      v_unknown := true;
    else
      v_total := v_total + round(v_take * v_batch.unit_cost, 2);
    end if;
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then
    raise exception 'Barcode % does not have enough stock left (% short).', p_barcode, v_left;
  end if;
  return case when v_unknown then null else v_total end;
end;
$$;

create or replace function private.tafi_admin_id_for(p_session_token uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select s.tafi_admin_id into v_id from public.tafi_admin_session s
  where s.session_token = p_session_token and s.expires_at > now();
  if v_id is null then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;
  return v_id;
end;
$$;

revoke all on function private.tafi_batch_label(bigint) from public, anon, authenticated;
revoke all on function private.tafi_batch_sync(text) from public, anon, authenticated;
revoke all on function private.tafi_batch_changed() from public, anon, authenticated;
revoke all on function private.tafi_batch_consume(text, bigint, text, uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function private.tafi_admin_id_for(uuid) from public, anon, authenticated;

-- Stock already on hand becomes one opening batch per barcode (dated by its first stock-in).
insert into public.tafi_stock_batch
  (barcode, stock_no, item_description, unit_of_measure, received_at, quantity_in, quantity_remaining, unit_cost, source, note)
select s.barcode, s.stock_no, s.item_description, s.unit_of_measure,
       coalesce((select (min(r.date)::timestamp at time zone 'Asia/Manila') from public.stock_in_records r where r.barcode = s.barcode), s.created_at),
       s.scan_count, s.scan_count, s.price, 'opening', 'Stock on hand when batches started'
from public.tafi_admin_stock_in_scans s
where s.scan_count > 0
  and not exists (select 1 from public.tafi_stock_batch b where b.barcode = s.barcode);

drop trigger if exists tafi_stock_batch_changed on public.tafi_stock_batch;
create trigger tafi_stock_batch_changed after insert or update or delete on public.tafi_stock_batch
  for each row execute function private.tafi_batch_changed();
drop trigger if exists tafi_stock_batch_movement_changed on public.tafi_stock_batch_movement;
create trigger tafi_stock_batch_movement_changed after insert or update or delete on public.tafi_stock_batch_movement
  for each row execute function private.tafi_batch_changed();

-- Bring the records in line with the batches once.
do $$
declare v_barcode text;
begin
  for v_barcode in select s.barcode from public.tafi_admin_stock_in_scans s loop
    perform private.tafi_batch_sync(v_barcode);
  end loop;
end;
$$;

-- Receive stock: one new batch (time-stamped) with its quantity, price per item and reference.
-- A barcode seen for the first time needs the inventory item it belongs to.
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

-- Price of one batch (also fixes the cost of what already went out of that batch at TAFI).
create or replace function public.tafi_admin_set_stock_batch_cost(p_session_token uuid, p_batch_id bigint, p_unit_cost numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  if p_unit_cost is not null and (p_unit_cost < 0 or p_unit_cost > 9999999999.99 or p_unit_cost <> round(p_unit_cost, 2)) then
    raise exception 'Price per item must be zero or more, with at most two decimals.';
  end if;
  update public.tafi_stock_batch set unit_cost = p_unit_cost where id = p_batch_id;
  if not found then
    raise exception 'The batch was not found.';
  end if;
  update public.tafi_stock_batch_movement m
  set unit_cost = p_unit_cost, total_cost = round(m.quantity * p_unit_cost, 2)
  where m.batch_id = p_batch_id;
end;
$$;

-- Reference / note of one batch.
create or replace function public.tafi_admin_update_stock_batch_details(p_session_token uuid, p_batch_id bigint, p_reference text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  update public.tafi_stock_batch
  set reference = nullif(btrim(p_reference), ''), note = nullif(btrim(p_note), '')
  where id = p_batch_id;
  if not found then
    raise exception 'The batch was not found.';
  end if;
end;
$$;

-- Every batch, oldest first per barcode; fifo_order 1 = goes out next.
create or replace function public.tafi_admin_list_stock_batches(p_session_token uuid, p_include_empty boolean default true)
returns table (batch_id bigint, batch_no text, barcode text, stock_no text, item_description text, unit_of_measure text,
  received_at timestamptz, quantity_in bigint, quantity_remaining bigint, unit_cost numeric, total_cost numeric,
  remaining_value numeric, reference text, note text, source text, fifo_order integer, received_by text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  return query
  select b.id, private.tafi_batch_label(b.id), b.barcode, b.stock_no, b.item_description, b.unit_of_measure,
         b.received_at, b.quantity_in, b.quantity_remaining, b.unit_cost, round(b.quantity_in * b.unit_cost, 2),
         round(b.quantity_remaining * b.unit_cost, 2), b.reference, b.note, b.source,
         case when b.quantity_remaining > 0 then
           (row_number() over (partition by b.barcode, (b.quantity_remaining > 0) order by b.received_at, b.id))::integer
         end,
         a.name
  from public.tafi_stock_batch b
  left join public.tafi_admin a on a.id = b.received_by_tafi_admin_id
  where p_include_empty or b.quantity_remaining > 0
  order by b.stock_no, b.barcode, b.received_at, b.id;
end;
$$;

-- Stock card of one stock number: every batch received and every batch movement, in time order,
-- with the running quantity and the running value (exact FIFO cost).
create or replace function private.tafi_stock_card(p_stock_no text)
returns table (entry_at timestamptz, entry_date date, entry_type text, batch_no text, barcode text, reference text,
  description text, in_qty bigint, in_unit_cost numeric, in_total numeric, out_qty bigint, out_unit_cost numeric,
  out_total numeric, balance_qty numeric, balance_value numeric, value_complete boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with lines as (
    select b.received_at as at, 0 as kind, b.id as seq, private.tafi_batch_label(b.id) as batch_no, b.barcode,
           b.reference,
           case b.source when 'opening' then 'Opening stock' when 'adjustment' then 'Count correction (added)' when 'scan' then 'Scanned in' else 'Received' end
             || coalesce(' · ' || b.note, '') as description,
           b.quantity_in as in_qty, b.unit_cost as in_unit_cost, round(b.quantity_in * b.unit_cost, 2) as in_total,
           null::bigint as out_qty, null::numeric as out_unit_cost, null::numeric as out_total,
           b.quantity_in as qty_delta, round(b.quantity_in * b.unit_cost, 2) as value_delta,
           (b.unit_cost is not null) as known
    from public.tafi_stock_batch b
    where b.stock_no = p_stock_no
    union all
    select m.moved_at, 1, m.id, private.tafi_batch_label(m.batch_id), m.barcode,
           case when h.preparation_id is not null then 'HOITF ' || h.hoitf_year || '-' || h.hoitf_sequence end,
           case m.movement_type when 'delivery' then 'Delivered to ' || nullif(m.branch_name, '')
             when 'adjustment' then 'Count correction (removed)' else 'Stock out' end
             || coalesce(' · ' || m.note, ''),
           null, null, null,
           m.quantity, m.unit_cost, m.total_cost,
           -m.quantity, -m.total_cost, (m.unit_cost is not null)
    from public.tafi_stock_batch_movement m
    left join public.tafi_admin_hoitf_numbers h on h.preparation_id = m.preparation_id
    where m.stock_no = p_stock_no
  )
  select l.at, (l.at at time zone 'Asia/Manila')::date, case l.kind when 0 then 'in' else 'out' end, l.batch_no, l.barcode,
         l.reference, l.description, l.in_qty, l.in_unit_cost, l.in_total, l.out_qty, l.out_unit_cost, l.out_total,
         sum(l.qty_delta) over w,
         sum(coalesce(l.value_delta, 0)) over w,
         bool_and(l.known) over w
  from lines l
  window w as (order by l.at, l.kind, l.seq rows between unbounded preceding and current row)
  order by l.at, l.kind, l.seq
$$;
revoke all on function private.tafi_stock_card(text) from public, anon, authenticated;

create or replace function public.tafi_admin_list_stock_card(p_session_token uuid, p_stock_no text)
returns table (entry_at timestamptz, entry_date date, entry_type text, batch_no text, barcode text, reference text,
  description text, in_qty bigint, in_unit_cost numeric, in_total numeric, out_qty bigint, out_unit_cost numeric,
  out_total numeric, balance_qty numeric, balance_value numeric, value_complete boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  return query select * from private.tafi_stock_card(p_stock_no);
end;
$$;

create or replace function public.accountant_list_tafi_stock_card(p_session_token uuid, p_stock_no text)
returns table (entry_at timestamptz, entry_date date, entry_type text, batch_no text, barcode text, reference text,
  description text, in_qty bigint, in_unit_cost numeric, in_total numeric, out_qty bigint, out_unit_cost numeric,
  out_total numeric, balance_qty numeric, balance_value numeric, value_complete boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.accountant_session s where s.session_token = p_session_token and s.expires_at > now()) then
    raise exception 'Accountant session is invalid or expired' using errcode = '28000';
  end if;
  return query select * from private.tafi_stock_card(p_stock_no);
end;
$$;

-- Stock numbers that have a stock card (for the pickers).
create or replace function private.tafi_stock_card_items()
returns table (stock_no text, item_description text, unit_of_measure text, on_hand numeric)
language sql stable security definer set search_path = '' as $$
  select b.stock_no, max(b.item_description), max(b.unit_of_measure), sum(b.quantity_remaining)::numeric
  from public.tafi_stock_batch b group by b.stock_no order by b.stock_no
$$;
revoke all on function private.tafi_stock_card_items() from public, anon, authenticated;
create or replace function public.tafi_admin_list_stock_card_items(p_session_token uuid)
returns table (stock_no text, item_description text, unit_of_measure text, on_hand numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  return query select * from private.tafi_stock_card_items();
end;
$$;
create or replace function public.accountant_list_tafi_stock_card_items(p_session_token uuid)
returns table (stock_no text, item_description text, unit_of_measure text, on_hand numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.accountant_session s where s.session_token = p_session_token and s.expires_at > now()) then
    raise exception 'Accountant session is invalid or expired' using errcode = '28000';
  end if;
  return query select * from private.tafi_stock_card_items();
end;
$$;

-- ---- Existing Barcode Inventory actions, now through batches -----------------------------------

-- Barcode list: total value = exact value of the batches left.
create or replace function public.tafi_admin_list_stock_in_scans(p_session_token uuid)
 returns table(barcode text, stock_no text, item_description text, unit_of_measure text, price numeric, total_price numeric, scan_count bigint, needs_stock_selection boolean, updated_at timestamp with time zone, created_at timestamp with time zone)
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  return query
  select saved.barcode, saved.stock_no, saved.item_description, saved.unit_of_measure, saved.price,
         (select case when count(b.unit_cost) = count(*) then round(sum(b.quantity_remaining * b.unit_cost), 2) end
          from public.tafi_stock_batch b where b.barcode = saved.barcode and b.quantity_remaining > 0),
         saved.scan_count, false, saved.updated_at, saved.created_at
  from public.tafi_admin_stock_in_scans as saved
  order by saved.stock_no, saved.barcode;
end;
$$;

-- Add a new barcode with a quantity = receive its first batch (price can be set later).
create or replace function public.tafi_admin_add_manual_barcode_inventory(p_session_token uuid, p_barcode text, p_stock_inventory_id uuid, p_quantity bigint)
 returns table(barcode text, stock_no text, item_description text, unit_of_measure text, price numeric, total_price numeric, scan_count bigint, needs_stock_selection boolean, updated_at timestamp with time zone, created_at timestamp with time zone)
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_barcode text := nullif(btrim(p_barcode), '');
begin
  perform private.tafi_admin_id_for(p_session_token);
  if p_stock_inventory_id is null then
    raise exception 'Select an inventory item.';
  end if;
  if exists (select 1 from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode) then
    raise exception 'This barcode already exists in Barcode Inventory. Use Receive stock to add a new batch.';
  end if;
  perform public.tafi_admin_receive_stock(p_session_token, v_barcode, p_quantity, null, null, null, p_stock_inventory_id);
  return query select * from public.tafi_admin_list_stock_in_scans(p_session_token) l where l.barcode = v_barcode;
end;
$$;

-- Editing a barcode's count = a count correction: more adds a batch (at the latest batch's price),
-- less takes the difference out oldest-first. Both show on the stock card.
create or replace function public.tafi_admin_update_stock_in_scan_count(p_session_token uuid, p_barcode text, p_scan_count bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_admin uuid := private.tafi_admin_id_for(p_session_token);
  v_barcode text := nullif(btrim(p_barcode), '');
  v_scan public.tafi_admin_stock_in_scans;
  v_current bigint;
begin
  if v_barcode is null then
    raise exception 'A barcode is required.';
  end if;
  if p_scan_count is null or p_scan_count < 0 or p_scan_count > 99999999999 then
    raise exception 'Item count must be a whole number from 0 to 99,999,999,999.';
  end if;
  select * into v_scan from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode for update;
  if not found then
    raise exception 'The barcode was not found in Barcode Inventory.';
  end if;
  select coalesce(sum(b.quantity_remaining), 0) into v_current from public.tafi_stock_batch b where b.barcode = v_barcode;
  if p_scan_count > v_current then
    insert into public.tafi_stock_batch
      (barcode, stock_no, item_description, unit_of_measure, quantity_in, quantity_remaining, unit_cost, note, source, received_by_tafi_admin_id)
    values (v_scan.barcode, v_scan.stock_no, v_scan.item_description, v_scan.unit_of_measure,
      p_scan_count - v_current, p_scan_count - v_current,
      (select b.unit_cost from public.tafi_stock_batch b where b.barcode = v_barcode order by b.received_at desc, b.id desc limit 1),
      'Count corrected in Barcode Inventory', 'adjustment', v_admin);
  elsif p_scan_count < v_current then
    perform private.tafi_batch_consume(v_barcode, v_current - p_scan_count, 'adjustment', v_admin, null, null, '',
      'Count corrected in Barcode Inventory');
  end if;
  return p_scan_count;
end;
$$;

-- Delete a barcode: only with nothing left and nothing ever delivered from it.
create or replace function public.tafi_admin_delete_stock_in_scan(p_session_token uuid, p_barcode text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_barcode text := nullif(btrim(p_barcode), '');
  v_count bigint;
begin
  perform private.tafi_admin_id_for(p_session_token);
  select s.scan_count into v_count from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode for update;
  if not found then
    raise exception 'The barcode was not found in Barcode Inventory.';
  end if;
  if v_count <> 0 then
    raise exception 'Only barcode items with a count of zero can be deleted.';
  end if;
  if exists (select 1 from public.tafi_stock_batch_movement m where m.barcode = v_barcode and m.movement_type <> 'adjustment') then
    raise exception 'This barcode has deliveries on its stock card, so it is kept for the records.';
  end if;
  delete from public.tafi_stock_batch_movement m where m.barcode = v_barcode;
  delete from public.tafi_stock_batch b where b.barcode = v_barcode;
  delete from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode;
  return v_barcode;
end;
$$;

-- Old "total price of a barcode": sets the price of its batches that have none yet.
create or replace function public.tafi_admin_update_stock_in_scan_total_price(p_session_token uuid, p_barcode text, p_total_price numeric)
 returns table(barcode text, total_price numeric, price numeric)
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_barcode text := nullif(btrim(p_barcode), '');
  v_qty bigint;
  v_unit numeric;
begin
  perform private.tafi_admin_id_for(p_session_token);
  if p_total_price is null or p_total_price < 0 or p_total_price <> round(p_total_price, 2) then
    raise exception 'Total price must be zero or greater and have no more than two decimal places.';
  end if;
  select sum(b.quantity_remaining) into v_qty from public.tafi_stock_batch b
  where b.barcode = v_barcode and b.quantity_remaining > 0 and b.unit_cost is null;
  if coalesce(v_qty, 0) = 0 then
    raise exception 'Every batch of this barcode already has a price. Change a batch''s price under Batches.';
  end if;
  v_unit := p_total_price / v_qty;
  update public.tafi_stock_batch b set unit_cost = v_unit
  where b.barcode = v_barcode and b.quantity_remaining > 0 and b.unit_cost is null;
  update public.tafi_stock_batch_movement m set unit_cost = v_unit, total_cost = round(m.quantity * v_unit, 2)
  where m.batch_id in (select b.id from public.tafi_stock_batch b where b.barcode = v_barcode and b.unit_cost = v_unit)
    and m.unit_cost is null;
  return query select l.barcode, l.total_price, l.price
    from public.tafi_admin_list_stock_in_scans(p_session_token) l where l.barcode = v_barcode;
end;
$$;

-- Old "price per item for a stock number": sets the price of its batches that have none yet.
create or replace function public.tafi_admin_update_stock_in_scan_prices_by_stock_no(p_session_token uuid, p_stock_no text, p_unit_price numeric)
 returns table(updated_count integer)
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_stock_no text := nullif(btrim(p_stock_no), '');
  v_count integer;
begin
  perform private.tafi_admin_id_for(p_session_token);
  if p_unit_price is null or p_unit_price < 0 or p_unit_price > 9999999999.99 or p_unit_price <> round(p_unit_price, 2) then
    raise exception 'Per item price must be zero or greater and have no more than two decimal places.';
  end if;
  with updated as (
    update public.tafi_stock_batch b set unit_cost = p_unit_price
    where b.stock_no = v_stock_no and b.unit_cost is null
    returning b.id, b.barcode
  ), moved as (
    update public.tafi_stock_batch_movement m set unit_cost = p_unit_price, total_cost = round(m.quantity * p_unit_price, 2)
    where m.batch_id in (select id from updated)
    returning m.id
  )
  select count(distinct updated.barcode)::integer into v_count from updated;
  if v_count = 0 then
    raise exception 'All batches for this stock number already have a price. Change a batch''s price under Batches.';
  end if;
  return query select v_count;
end;
$$;

-- Manual stock out of one barcode (not used by the screens today): oldest batch first.
create or replace function public.tafi_admin_record_stock_out_scan(p_session_token uuid, p_barcode text, p_quantity numeric default 1, p_date date default current_date)
 returns table(barcode text, stock_no text, item_description text, unit_of_measure text, stock_out_count bigint, date date, remaining_count bigint)
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_admin uuid := private.tafi_admin_id_for(p_session_token);
  v_barcode text := nullif(btrim(p_barcode), '');
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity <> trunc(p_quantity) then
    raise exception 'Stock-out quantity must be a whole number greater than zero.';
  end if;
  if not exists (select 1 from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode) then
    raise exception 'This barcode is not in Barcode Inventory.';
  end if;
  perform private.tafi_batch_consume(v_barcode, p_quantity::bigint, 'stock_out', v_admin, null, null, '', null);
  return query
  select r.barcode, r.stock_no, r.item_description, r.unit_of_measure, r.stock_out_count, r.date,
         (select s.scan_count from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode)
  from public.stock_out_records r
  where r.barcode = v_barcode and r.date = (now() at time zone 'Asia/Manila')::date and r.branch = '';
end;
$$;

-- Old helper that changed the barcode count directly (unused by any app): it would bypass the
-- batches, and it had no session check at all.
revoke all on function public.tafi_admin_deduct_stock_inventory(uuid, numeric) from public, anon, authenticated;

-- Scanner app (one scan = +1): scans go into a batch. Scans of the same barcode by the same
-- TAFI Admin on the same day go into one batch while nothing has gone out of it and no other
-- batch came after it; otherwise a new batch starts. The price is set later under Batches.
-- p_date is kept for the app's call but the batch is stamped with the real time.
create or replace function public.tafi_admin_record_stock_in_scan(p_session_token uuid, p_barcode text, p_stock_no text default null, p_date date default current_date)
returns table (barcode text, stock_no text, item_description text, unit_of_measure text, scan_count bigint, needs_stock_selection boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.tafi_admin_id_for(p_session_token);
  v_barcode text := nullif(btrim(p_barcode), '');
  v_stock_no text := nullif(btrim(p_stock_no), '');
  v_scan public.tafi_admin_stock_in_scans;
  v_item_description text;
  v_unit text;
  v_matches integer;
  v_batch_id bigint;
begin
  if v_barcode is null then
    raise exception 'A barcode is required.';
  end if;
  select * into v_scan from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode for update;

  if v_scan.barcode is null then
    if v_stock_no is null then
      return query select v_barcode, null::text, null::text, null::text, 0::bigint, true;
      return;
    end if;
    select count(*)::integer into v_matches from public.inventory_information i where i.stock_no = v_stock_no;
    if v_matches = 0 then
      raise exception 'The selected stock number does not exist.';
    elsif v_matches > 1 then
      raise exception 'The selected stock number is not unique.';
    end if;
    select i.item_description, i.unit_of_measure into v_item_description, v_unit
    from public.inventory_information i where i.stock_no = v_stock_no;
    insert into public.tafi_admin_stock_in_scans (barcode, stock_no, item_description, unit_of_measure, scan_count)
    values (v_barcode, v_stock_no, v_item_description, v_unit, 0)
    returning * into v_scan;
  elsif v_stock_no is not null and v_stock_no <> v_scan.stock_no then
    raise exception 'This barcode is already linked to a different item.';
  end if;

  select b.id into v_batch_id
  from public.tafi_stock_batch b
  where b.barcode = v_barcode
  order by b.received_at desc, b.id desc
  limit 1
  for update;
  if v_batch_id is not null and not exists (
    select 1 from public.tafi_stock_batch b
    where b.id = v_batch_id and b.source = 'scan'
      and b.received_by_tafi_admin_id is not distinct from v_admin
      and (b.received_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date
      and b.quantity_remaining = b.quantity_in
  ) then
    v_batch_id := null;
  end if;

  if v_batch_id is null then
    insert into public.tafi_stock_batch
      (barcode, stock_no, item_description, unit_of_measure, quantity_in, quantity_remaining, source, received_by_tafi_admin_id)
    values (v_scan.barcode, v_scan.stock_no, v_scan.item_description, v_scan.unit_of_measure, 1, 1, 'scan', v_admin);
  else
    update public.tafi_stock_batch b
    set quantity_in = b.quantity_in + 1, quantity_remaining = b.quantity_remaining + 1
    where b.id = v_batch_id;
  end if;

  return query
  select s.barcode, s.stock_no, s.item_description, s.unit_of_measure, s.scan_count, false
  from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode;
end;
$$;

-- Scanner app undo: takes scans back off today's scan batch of this barcode, if nothing went out of it.
create or replace function public.tafi_admin_undo_stock_in_scan(p_session_token uuid, p_barcode text, p_quantity integer default 1, p_date date default current_date)
returns table (barcode text, stock_no text, item_description text, unit_of_measure text, scan_count bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.tafi_admin_id_for(p_session_token);
  v_barcode text := nullif(btrim(p_barcode), '');
  v_batch public.tafi_stock_batch;
begin
  if v_barcode is null then
    raise exception 'A barcode is required.';
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Undo quantity must be at least 1.';
  end if;
  if not exists (select 1 from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode) then
    raise exception 'This barcode is not in Barcode Inventory.';
  end if;

  select * into v_batch
  from public.tafi_stock_batch b
  where b.barcode = v_barcode and b.source = 'scan'
    and b.received_by_tafi_admin_id is not distinct from v_admin
    and (b.received_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date
  order by b.received_at desc, b.id desc
  limit 1
  for update;
  if v_batch.id is null or v_batch.quantity_in < p_quantity then
    raise exception 'Only scans made today can be undone, and not more than were scanned in.';
  end if;
  if v_batch.quantity_remaining < v_batch.quantity_in then
    raise exception 'Part of this batch has already gone out, so the scan cannot be undone. Use a count correction instead.';
  end if;

  if v_batch.quantity_in = p_quantity then
    delete from public.tafi_stock_batch b where b.id = v_batch.id;
  else
    update public.tafi_stock_batch b
    set quantity_in = b.quantity_in - p_quantity, quantity_remaining = b.quantity_remaining - p_quantity
    where b.id = v_batch.id;
  end if;

  return query
  select s.barcode, s.stock_no, s.item_description, s.unit_of_measure, s.scan_count
  from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode;
end;
$$;
grant execute on function public.tafi_admin_record_stock_in_scan(uuid, text, text, date) to authenticated;
grant execute on function public.tafi_admin_undo_stock_in_scan(uuid, text, integer, date) to authenticated;
revoke all on function public.tafi_admin_record_stock_in_scan(uuid, text, text, date) from public, anon;
revoke all on function public.tafi_admin_undo_stock_in_scan(uuid, text, integer, date) from public, anon;

grant execute on function public.tafi_admin_receive_stock(uuid, text, bigint, numeric, text, text, uuid) to authenticated;
grant execute on function public.tafi_admin_set_stock_batch_cost(uuid, bigint, numeric) to authenticated;
grant execute on function public.tafi_admin_update_stock_batch_details(uuid, bigint, text, text) to authenticated;
grant execute on function public.tafi_admin_list_stock_batches(uuid, boolean) to authenticated;
grant execute on function public.tafi_admin_list_stock_card(uuid, text) to authenticated;
grant execute on function public.accountant_list_tafi_stock_card(uuid, text) to authenticated;
grant execute on function public.tafi_admin_list_stock_card_items(uuid) to authenticated;
grant execute on function public.accountant_list_tafi_stock_card_items(uuid) to authenticated;
revoke all on function public.tafi_admin_receive_stock(uuid, text, bigint, numeric, text, text, uuid) from anon;
revoke all on function public.tafi_admin_set_stock_batch_cost(uuid, bigint, numeric) from anon;
revoke all on function public.tafi_admin_update_stock_batch_details(uuid, bigint, text, text) from anon;
revoke all on function public.tafi_admin_list_stock_batches(uuid, boolean) from anon;
revoke all on function public.tafi_admin_list_stock_card(uuid, text) from anon;
revoke all on function public.accountant_list_tafi_stock_card(uuid, text) from anon;
revoke all on function public.tafi_admin_list_stock_card_items(uuid) from anon;
revoke all on function public.accountant_list_tafi_stock_card_items(uuid) from anon;

-- ---- Delivery to a branch: FIFO, and the branch is charged the exact batch cost -----------------

CREATE OR REPLACE FUNCTION public.tafi_admin_complete_stock_request_preparation(p_session_token uuid, p_preparation_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tafi_admin_id uuid;
  v_preparation public.tafi_stock_request_preparations%rowtype;
  v_item record;
  v_request_count integer;
  v_branch_name text;
  v_delivery_date date := (now() at time zone 'Asia/Manila')::date;
  v_cost numeric;
begin
  select admin_session.tafi_admin_id
  into v_tafi_admin_id
  from public.tafi_admin_session as admin_session
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();

  if not found then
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

  select branch.name
  into v_branch_name
  from public.branch as branch
  where branch.id = v_preparation.branch_id;

  if not found or nullif(btrim(v_branch_name), '') is null then
    raise exception 'The requesting branch could not be found.';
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

  if exists (
    select 1
    from (
      select request.stock_inventory_id,
             sum(request.quantity_requested) as requested_quantity
      from public.branch_stock_requests as request
      where request.preparation_id = p_preparation_id
      group by request.stock_inventory_id
    ) as requested
    full join (
      select item.stock_inventory_id,
             sum(item.quantity) as prepared_quantity
      from public.tafi_stock_request_preparation_items as item
      where item.preparation_id = p_preparation_id
      group by item.stock_inventory_id
    ) as prepared
      on prepared.stock_inventory_id = requested.stock_inventory_id
    where coalesce(requested.requested_quantity, 0)
      <> coalesce(prepared.prepared_quantity, 0)
  ) then
    raise exception 'Prepared quantities must exactly match all requested quantities.';
  end if;

  for v_item in
    select item.barcode,
           item.stock_inventory_id,
           item.stock_no,
           item.item_description,
           item.unit_of_measure,
           item.quantity
    from public.tafi_stock_request_preparation_items as item
    where item.preparation_id = p_preparation_id
    order by item.barcode
    for update
  loop
    -- Oldest batch first (FIFO); each batch used is kept with its own cost.
    v_cost := private.tafi_batch_consume(
      v_item.barcode, v_item.quantity::bigint, 'delivery', v_tafi_admin_id,
      p_preparation_id, v_preparation.branch_id, btrim(v_branch_name), null);
    update public.tafi_stock_request_preparation_items as prepared
    set total_cost = v_cost,
        unit_price = case when v_cost is null then null else round(v_cost / v_item.quantity, 2) end,
        updated_at = now()
    where prepared.preparation_id = p_preparation_id
      and prepared.barcode = v_item.barcode;

  end loop;

  update public.branch_stock_requests as request
  set status = 'delivered',
      quantity_delivered = request.quantity_requested,
      delivered_at = now(),
      delivered_by_tafi_admin_id = v_tafi_admin_id
  where request.preparation_id = p_preparation_id
    and request.status = 'preparing';

  update public.tafi_stock_request_preparations
  set status = 'delivered',
      updated_at = now(),
      delivered_at = now()
  where id = p_preparation_id;

  return v_request_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.branch_admin_receive_stock_request(p_session_token uuid, p_request_id uuid, p_quantity_received numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_branch_id uuid;
  v_branch_admin_id uuid;
  v_stock_inventory_id uuid;
  v_preparation_id uuid;
  v_stock_no text;
  v_item_description text;
  v_unit_of_measure text;
  v_quantity_requested numeric(14, 3);
  v_quantity_delivered numeric(14, 3);
  v_status text;
  v_total_price numeric;
  v_per_item_price numeric;
  v_record_total_price numeric;
  v_record_date date := (now() at time zone 'Asia/Manila')::date;
  v_receipt_id uuid;
begin
  select branch_admin.id, branch_admin.branch_id
  into v_branch_admin_id, v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as branch_admin
    on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();

  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  if p_quantity_received is null
    or p_quantity_received < 0
    or p_quantity_received <> trunc(p_quantity_received) then
    raise exception 'Received quantity must be a whole number zero or greater';
  end if;

  select request.stock_inventory_id,
         request.preparation_id,
         request.quantity_requested,
         request.quantity_delivered,
         request.status
  into v_stock_inventory_id,
       v_preparation_id,
       v_quantity_requested,
       v_quantity_delivered,
       v_status
  from public.branch_stock_requests as request
  where request.id = p_request_id
    and request.branch_id = v_branch_id
  for update;

  if not found then
    raise exception 'Stock request was not found for this branch';
  end if;

  if v_status <> 'delivered' then
    raise exception 'Only delivered stock requests can be received';
  end if;

  if p_quantity_received > v_quantity_delivered then
    raise exception 'Received quantity cannot exceed the delivered quantity';
  end if;

  select stock.stock_no, stock.item_description, stock.unit_of_measure
  into v_stock_no, v_item_description, v_unit_of_measure
  from public.tafi_stock_inventory as stock
  where stock.id = v_stock_inventory_id;

  if not found then
    raise exception 'The delivered stock item could not be found';
  end if;

  select case
           when count(item.id) > 0
             and count(coalesce(item.total_cost, item.unit_price)) = count(item.id)
           then sum(coalesce(item.total_cost, item.quantity * item.unit_price))
           else null::numeric
         end
  into v_total_price
  from public.tafi_stock_request_preparation_items as item
  where item.preparation_id = v_preparation_id
    and item.stock_inventory_id = v_stock_inventory_id;

  v_per_item_price := v_total_price / nullif(v_quantity_delivered, 0);
  v_record_total_price := case
    when v_total_price is null then null
    when p_quantity_received = v_quantity_delivered then v_total_price
    else round(v_per_item_price * p_quantity_received, 2)
  end;

  insert into public.branch_inventory (branch_id, stock_inventory_id, available)
  values (v_branch_id, v_stock_inventory_id, p_quantity_received)
  on conflict (branch_id, stock_inventory_id)
  do update set available = public.branch_inventory.available + excluded.available;

  insert into public.branch_stock_receipt_history (
    request_id,
    branch_id,
    stock_inventory_id,
    quantity_requested,
    quantity_delivered,
    quantity_received,
    received_by_branch_admin_id
  )
  values (
    p_request_id,
    v_branch_id,
    v_stock_inventory_id,
    v_quantity_requested,
    v_quantity_delivered,
    p_quantity_received,
    v_branch_admin_id
  )
  returning id into v_receipt_id;

  insert into public.branch_stock_in_record (
    request_id,
    branch_id,
    stock_inventory_id,
    stock_no,
    item_description,
    unit_of_measure,
    stock_in_count,
    per_item_price,
    total_price,
    date
  )
  values (
    p_request_id,
    v_branch_id,
    v_stock_inventory_id,
    v_stock_no,
    v_item_description,
    v_unit_of_measure,
    p_quantity_received,
    v_per_item_price,
    v_record_total_price,
    v_record_date
  );

  update public.branch_stock_requests
  set status = 'received',
      quantity_received = p_quantity_received,
      received_at = now(),
      received_by_branch_admin_id = v_branch_admin_id
  where id = p_request_id;

  return v_receipt_id;
end;
$function$;
