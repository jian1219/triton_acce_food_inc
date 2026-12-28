-- Super Admin: correct the day stock came into TAFI (TAFI Stock Inventory > Overview), when it was
-- entered later than it really arrived. One batch, or several together. The time of day stays.
--   * The receiving calendar, stock card, first-in-first-out order and daily stock-in records follow
--     (the records through the trigger on tafi_stock_batch). Quantities and prices do not change,
--     and what already went out stays taken from the batch it came from.
--   * Stock cannot arrive after it already went out, or before the item's opening stock was counted.
--   * sa_change_delivery_date keeps a delivery line one second after its batch came in when the
--     batch was entered after the delivery. Those lines go back toward the real delivery time.
create function public.sa_change_stock_received_date(p_batch_ids bigint[], p_date date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := timezone('Asia/Manila', now())::date;
  v_batch public.tafi_stock_batch;
  v_label text;
  v_new timestamptz;
  v_first_out timestamptz;
  v_opening date;
  v_changed integer := 0;
begin
  perform private.require_super_admin();
  if p_date is null then
    raise exception 'Choose the date' using errcode = '22023';
  end if;
  if p_date > v_today then
    raise exception 'The date cannot be in the future' using errcode = '22023';
  end if;
  if p_date < v_today - 90 then
    raise exception 'The date can be at most 90 days ago' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_batch_ids), 0) = 0
    or (select count(*) from public.tafi_stock_batch b where b.id = any (p_batch_ids)) <> (select count(distinct x) from unnest(p_batch_ids) x) then
    raise exception 'The batch was not found. Refresh the page.' using errcode = '22023';
  end if;

  for v_batch in select * from public.tafi_stock_batch b where b.id = any (p_batch_ids) order by b.id for update loop
    continue when (v_batch.received_at at time zone 'Asia/Manila')::date = p_date;
    v_label := format('%s (%s)', v_batch.item_description, private.tafi_batch_label(v_batch.id));
    if v_batch.source = 'opening' then
      raise exception '% is opening stock, so its date cannot be changed', v_label using errcode = '22023';
    end if;
    select max((b.received_at at time zone 'Asia/Manila')::date) into v_opening
    from public.tafi_stock_batch b where b.stock_no = v_batch.stock_no and b.source = 'opening';
    if p_date < v_opening then
      raise exception 'The opening stock of % was counted on %, so the date cannot be before that', v_label, to_char(v_opening, 'Mon FMDD, YYYY') using errcode = '22023';
    end if;
    select min(m.moved_at) into v_first_out from public.tafi_stock_batch_movement m where m.batch_id = v_batch.id;
    if p_date > (v_first_out at time zone 'Asia/Manila')::date then
      raise exception 'Some of % already went out on %, so it cannot have come in after that', v_label, to_char(v_first_out at time zone 'Asia/Manila', 'Mon FMDD, YYYY') using errcode = '22023';
    end if;

    v_new := least((p_date + (v_batch.received_at at time zone 'Asia/Manila')::time) at time zone 'Asia/Manila', v_first_out, now());
    update public.tafi_stock_batch b set received_at = v_new where b.id = v_batch.id;
    update public.tafi_stock_batch_movement m
    set moved_at = greatest(p.delivered_at, v_new + interval '1 second')
    from public.tafi_stock_request_preparations p
    where p.id = m.preparation_id and m.batch_id = v_batch.id and m.movement_type = 'delivery'
      and m.moved_at = v_batch.received_at + interval '1 second' and p.delivered_at < m.moved_at;

    perform private.audit('stock_received_date_changed', null, v_label, jsonb_build_object(
      'stock_no', v_batch.stock_no, 'from', (v_batch.received_at at time zone 'Asia/Manila')::date, 'to', p_date));
    v_changed := v_changed + 1;
  end loop;
  if v_changed = 0 then
    raise exception 'This is already the date' using errcode = '22023';
  end if;
  return v_changed;
end;
$$;
revoke all on function public.sa_change_stock_received_date(bigint[], date) from public, anon;
grant execute on function public.sa_change_stock_received_date(bigint[], date) to authenticated;
