-- TAFI stock card, laid out like the Excel inventory stock card, and the Accountant edits references.
--
-- Each line now carries a Reference and a Description in the Excel style:
--   * delivery to a branch:  Reference "HO ITF - <branch>",  Description "HO ITF No. <year-no.>"
--   * stock received:        Reference = the batch's DR / reference (e.g. "Sales Invoice"),
--                            Description = the batch's note (e.g. "SI No. 6119635816")
-- The Accountant can change the Reference and Description of any line. The change is kept on the
-- stock card only (card_reference / card_description); it does not change the batch's DR or the
-- HOITF. Clearing a field returns it to the automatic text.
-- The monthly TOTAL rows and the Beginning Inventory of each month are worked out on screen from
-- the running balance.

alter table public.tafi_stock_batch
  add column if not exists card_reference text,
  add column if not exists card_description text;
alter table public.tafi_stock_batch_movement
  add column if not exists card_reference text,
  add column if not exists card_description text;

drop function if exists public.tafi_admin_list_stock_card(uuid, text);
drop function if exists public.accountant_list_tafi_stock_card(uuid, text);
drop function if exists private.tafi_stock_card(text);

create function private.tafi_stock_card(p_stock_no text)
returns table (entry_at timestamptz, entry_date date, entry_type text, entry_id bigint, batch_no text, barcode text,
  reference text, description text, default_reference text, default_description text, edited boolean,
  in_qty bigint, in_unit_cost numeric, in_total numeric, out_qty bigint, out_unit_cost numeric,
  out_total numeric, balance_qty numeric, balance_value numeric, value_complete boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with lines as (
    select b.received_at as at, 0 as kind, b.id as seq, private.tafi_batch_label(b.id) as batch_no, b.barcode,
           coalesce(nullif(btrim(b.reference), ''),
             case b.source when 'opening' then 'Opening stock' when 'adjustment' then 'Count correction'
               when 'scan' then 'Scanned in' else 'Received' end) as default_reference,
           coalesce(nullif(btrim(b.note), ''),
             case when nullif(btrim(b.reference), '') is null then ''
               else case b.source when 'opening' then 'Opening stock' when 'adjustment' then 'Count correction (added)'
                 when 'scan' then 'Scanned in' else 'Received' end end) as default_description,
           b.card_reference, b.card_description,
           b.quantity_in as in_qty, b.unit_cost as in_unit_cost, round(b.quantity_in * b.unit_cost, 2) as in_total,
           null::bigint as out_qty, null::numeric as out_unit_cost, null::numeric as out_total,
           b.quantity_in as qty_delta, round(b.quantity_in * b.unit_cost, 2) as value_delta,
           (b.unit_cost is not null) as known
    from public.tafi_stock_batch b
    where b.stock_no = p_stock_no
    union all
    select m.moved_at, 1, m.id, private.tafi_batch_label(m.batch_id), m.barcode,
           case m.movement_type
             when 'delivery' then 'HO ITF - ' || coalesce(nullif(btrim(m.branch_name), ''), 'Branch')
             when 'adjustment' then 'Count correction'
             else 'Stock out' || coalesce(' - ' || nullif(btrim(m.branch_name), ''), '') end,
           concat_ws(' · ',
             case when h.preparation_id is not null then 'HO ITF No. ' || h.hoitf_year || '-' || h.hoitf_sequence
                  when m.movement_type = 'adjustment' then 'Count correction (removed)' end,
             nullif(btrim(m.note), '')),
           m.card_reference, m.card_description,
           null, null, null,
           m.quantity, m.unit_cost, m.total_cost,
           -m.quantity, -m.total_cost, (m.unit_cost is not null)
    from public.tafi_stock_batch_movement m
    left join public.tafi_admin_hoitf_numbers h on h.preparation_id = m.preparation_id
    where m.stock_no = p_stock_no
  )
  select l.at, (l.at at time zone 'Asia/Manila')::date, case l.kind when 0 then 'in' else 'out' end, l.seq,
         l.batch_no, l.barcode,
         coalesce(l.card_reference, l.default_reference), coalesce(l.card_description, l.default_description),
         l.default_reference, l.default_description,
         (l.card_reference is not null or l.card_description is not null),
         l.in_qty, l.in_unit_cost, l.in_total, l.out_qty, l.out_unit_cost, l.out_total,
         sum(l.qty_delta) over w,
         sum(coalesce(l.value_delta, 0)) over w,
         bool_and(l.known) over w
  from lines l
  window w as (order by l.at, l.kind, l.seq rows between unbounded preceding and current row)
  order by l.at, l.kind, l.seq
$$;
revoke all on function private.tafi_stock_card(text) from public, anon, authenticated;

create function public.tafi_admin_list_stock_card(p_session_token uuid, p_stock_no text)
returns table (entry_at timestamptz, entry_date date, entry_type text, entry_id bigint, batch_no text, barcode text,
  reference text, description text, default_reference text, default_description text, edited boolean,
  in_qty bigint, in_unit_cost numeric, in_total numeric, out_qty bigint, out_unit_cost numeric,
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

create function public.accountant_list_tafi_stock_card(p_session_token uuid, p_stock_no text)
returns table (entry_at timestamptz, entry_date date, entry_type text, entry_id bigint, batch_no text, barcode text,
  reference text, description text, default_reference text, default_description text, edited boolean,
  in_qty bigint, in_unit_cost numeric, in_total numeric, out_qty bigint, out_unit_cost numeric,
  out_total numeric, balance_qty numeric, balance_value numeric, value_complete boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.accountant_id_for(p_session_token);
  return query select * from private.tafi_stock_card(p_stock_no);
end;
$$;

-- The Accountant changes the Reference / Description of one stock card line.
-- p_entry_type 'in' = a batch received, 'out' = a batch movement. Empty = back to the automatic text.
create function public.accountant_update_stock_card_entry(
  p_session_token uuid, p_entry_type text, p_entry_id bigint, p_reference text, p_description text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reference text := nullif(btrim(p_reference), '');
  v_description text := nullif(btrim(p_description), '');
begin
  perform private.accountant_id_for(p_session_token);
  if length(coalesce(v_reference, '')) > 200 or length(coalesce(v_description, '')) > 300 then
    raise exception 'The reference can be at most 200 characters and the description 300.';
  end if;
  if p_entry_type = 'in' then
    update public.tafi_stock_batch
    set card_reference = v_reference, card_description = v_description
    where id = p_entry_id;
  elsif p_entry_type = 'out' then
    update public.tafi_stock_batch_movement
    set card_reference = v_reference, card_description = v_description
    where id = p_entry_id;
  else
    raise exception 'Unknown stock card line.';
  end if;
  if not found then
    raise exception 'This stock card line was not found.';
  end if;
end;
$$;

revoke all on function public.tafi_admin_list_stock_card(uuid, text) from public, anon;
revoke all on function public.accountant_list_tafi_stock_card(uuid, text) from public, anon;
revoke all on function public.accountant_update_stock_card_entry(uuid, text, bigint, text, text) from public, anon;
grant execute on function public.tafi_admin_list_stock_card(uuid, text) to authenticated;
grant execute on function public.accountant_list_tafi_stock_card(uuid, text) to authenticated;
grant execute on function public.accountant_update_stock_card_entry(uuid, text, bigint, text, text) to authenticated;
