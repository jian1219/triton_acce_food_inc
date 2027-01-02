-- A delivery the branch has not counted by 9:00 PM (Manila) of the delivery day is received
-- automatically, as complete. One marked delivered at 9:00 PM or later waits for 9:00 PM the next day.
-- The branch can still count it, and report missing items, any time before that.

alter table public.branch_stock_requests add column if not exists auto_received_at timestamptz;
comment on column public.branch_stock_requests.auto_received_at is
  'Set when the line was received automatically at 9:00 PM because the branch did not count it.';

-- 'received' needs a Branch Admin, a HOITF line added by TAFI, or (new) the automatic receive.
do $m$
declare
  v_def text;
  v_old constant text := '(hoitf_added_by_tafi_admin_id IS NOT NULL)';
begin
  select pg_get_constraintdef(oid) into v_def from pg_constraint
  where conrelid = 'public.branch_stock_requests'::regclass and conname = 'branch_stock_requests_delivery_receipt_check';
  if v_def is null or length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'branch_stock_requests_delivery_receipt_check is not as expected';
  end if;
  alter table public.branch_stock_requests drop constraint branch_stock_requests_delivery_receipt_check;
  execute 'alter table public.branch_stock_requests add constraint branch_stock_requests_delivery_receipt_check '
    || replace(v_def, v_old, v_old || ' OR (auto_received_at IS NOT NULL)');
end;
$m$;

create or replace function private.delivery_auto_receive_at(p_delivered_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc('day', (p_delivered_at at time zone 'Asia/Manila') + interval '3 hours') + interval '21 hours')
    at time zone 'Asia/Manila';
$$;

-- Returns how many deliveries were received. p_now is only for testing.
create or replace function private.auto_receive_deliveries(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_preparation record;
  v_lines integer;
  v_count integer := 0;
begin
  for v_preparation in
    select p.id, p.branch_id
    from public.tafi_stock_request_preparations as p
    where p.status = 'delivered'
      and private.delivery_auto_receive_at(p.delivered_at) <= p_now
      and exists (select 1 from public.branch_stock_requests r where r.preparation_id = p.id and r.status = 'delivered')
    order by p.delivered_at
    for update of p skip locked
  loop
    begin
      -- Same lock order as branch_admin_confirm_stock_delivery.
      perform r.id from public.branch_stock_requests as r
      where r.preparation_id = v_preparation.id order by r.id for update;

      insert into public.branch_inventory (branch_id, stock_inventory_id, available)
      select r.branch_id, r.stock_inventory_id, sum(r.quantity_delivered)
      from public.branch_stock_requests as r
      where r.preparation_id = v_preparation.id and r.status = 'delivered'
      group by r.branch_id, r.stock_inventory_id
      on conflict (branch_id, stock_inventory_id)
      do update set available = public.branch_inventory.available + excluded.available;

      -- Branch stock-in, priced like branch_admin_receive_stock_request (its trigger adds the stock card line).
      insert into public.branch_stock_in_record (
        request_id, branch_id, stock_inventory_id, stock_no, item_description, unit_of_measure,
        stock_in_count, per_item_price, total_price, date
      )
      select r.id, r.branch_id, r.stock_inventory_id, stock.stock_no, stock.item_description, stock.unit_of_measure,
             r.quantity_delivered, price.total / r.quantity_delivered, price.total,
             (p_now at time zone 'Asia/Manila')::date
      from public.branch_stock_requests as r
      join public.tafi_stock_inventory as stock on stock.id = r.stock_inventory_id
      left join lateral (
        select case when count(item.id) > 0 and count(coalesce(item.total_cost, item.unit_price)) = count(item.id)
                    then sum(coalesce(item.total_cost, item.quantity * item.unit_price)) end as total
        from public.tafi_stock_request_preparation_items as item
        where item.preparation_id = r.preparation_id and item.stock_inventory_id = r.stock_inventory_id
      ) as price on true
      where r.preparation_id = v_preparation.id and r.status = 'delivered';

      -- The note is shown on every screen; AUTO_RECEIVED_NOTE in src/lib/stockFlow.jsx must match it.
      update public.branch_stock_requests
      set status = 'received', quantity_received = quantity_delivered, received_at = p_now, auto_received_at = p_now,
          receipt_note = 'Not counted. Received automatically at 9:00 PM.'
      where preparation_id = v_preparation.id and status = 'delivered';
      get diagnostics v_lines = row_count;

      perform private.audit('delivery_auto_received', v_preparation.id,
        (select format('HOITF %s-%s, %s', n.hoitf_year, n.hoitf_sequence, b.name)
         from public.branch as b left join public.tafi_admin_hoitf_numbers as n on n.preparation_id = v_preparation.id
         where b.id = v_preparation.branch_id),
        jsonb_build_object('items', v_lines));
      v_count := v_count + 1;
    exception when others then
      -- One bad delivery must not stop the others. It is tried again on the next run.
      raise warning 'Automatic receive of delivery % failed: %', v_preparation.id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.delivery_auto_receive_at(timestamptz) from public, anon, authenticated;
revoke all on function private.auto_receive_deliveries(timestamptz) from public, anon, authenticated;

-- 13:00 UTC is 9:00 PM in Manila. The runs until 11:50 PM only catch a delivery a run missed.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'auto-receive-deliveries') then
    perform cron.unschedule('auto-receive-deliveries');
  end if;
  perform cron.schedule('auto-receive-deliveries', '*/10 13-15 * * *', 'select private.auto_receive_deliveries()');
end;
$$;
