-- Branch Stock Records: stock in and stock out with prices.
--   Stock in  = items the branch received from TAFI (branch_stock_in_record, HOITF unit cost).
--   Stock out = daily consumption from the Daily Inventory Log (branch_inventory_daily_log).
-- A stock-out line is valued at the unit cost of that item's latest delivery to the branch on or
-- before the usage date (else its first later delivery, else TAFI's barcode price), so the
-- branch, TAFI Admin and Accountant can see consumption in pesos per day, week and month.

create function private.branch_stock_movements(p_branch_id uuid, p_from date, p_to date)
returns table (
  branch_id uuid,
  branch_name text,
  movement_date date,
  movement text,
  stock_inventory_id uuid,
  stock_no text,
  item_description text,
  unit_of_measure text,
  category text,
  quantity numeric,
  unit_price numeric,
  total_price numeric,
  price_source text,
  reference text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Choose a valid date range.';
  end if;
  if p_to - p_from > 400 then
    raise exception 'Choose a date range of 400 days or less.';
  end if;

  return query
  -- Stock in: received from TAFI
  select
    record.branch_id,
    branch.name,
    record.date,
    'in'::text,
    record.stock_inventory_id,
    record.stock_no,
    record.item_description,
    record.unit_of_measure,
    info.category,
    record.stock_in_count,
    round(record.per_item_price, 2),
    round(coalesce(record.total_price, record.per_item_price * record.stock_in_count), 2),
    case when record.per_item_price is null then 'none' else 'received' end,
    case when number.preparation_id is null then null else format('HOITF %s-%s', number.hoitf_year, number.hoitf_sequence) end
  from public.branch_stock_in_record as record
  join public.branch as branch on branch.id = record.branch_id
  left join public.tafi_stock_inventory as stock on stock.id = record.stock_inventory_id
  left join public.inventory_information as info on info.id = stock.inventory_id
  left join public.branch_stock_requests as request on request.id = record.request_id
  left join public.tafi_admin_hoitf_numbers as number on number.preparation_id = request.preparation_id
  where (p_branch_id is null or record.branch_id = p_branch_id)
    and record.date between p_from and p_to

  union all

  -- Stock out: daily consumption
  select
    item.branch_id,
    branch.name,
    log.usage_date,
    'out'::text,
    item.stock_inventory_id,
    coalesce(stock.stock_no, item.local_stock_no),
    coalesce(stock.item_description, item.local_item_description),
    coalesce(stock.unit_of_measure, item.local_unit_of_measure),
    coalesce(info.category, item.local_category),
    log.usage_quantity,
    round(price.unit_price, 2),
    round(price.unit_price * log.usage_quantity, 2),
    price.source,
    'Daily usage'::text
  from public.branch_inventory_daily_log as log
  join public.branch_inventory as item on item.id = log.branch_inventory_id
  join public.branch as branch on branch.id = item.branch_id
  left join public.tafi_stock_inventory as stock on stock.id = item.stock_inventory_id
  left join public.inventory_information as info on info.id = stock.inventory_id
  left join lateral (
    select candidate.unit_price, candidate.source
    from (
      (
        select received.per_item_price as unit_price, 'received'::text as source, 1 as rank
        from public.branch_stock_in_record as received
        where received.branch_id = item.branch_id
          and received.stock_inventory_id = item.stock_inventory_id
          and received.per_item_price is not null
          and received.date <= log.usage_date
        order by received.date desc, received.created_at desc
        limit 1
      )
      union all
      (
        select received.per_item_price, 'received'::text, 2
        from public.branch_stock_in_record as received
        where received.branch_id = item.branch_id
          and received.stock_inventory_id = item.stock_inventory_id
          and received.per_item_price is not null
          and received.date > log.usage_date
        order by received.date, received.created_at
        limit 1
      )
      union all
      (
        select avg(scan.price), 'tafi'::text, 3
        from public.tafi_admin_stock_in_scans as scan
        where stock.stock_no is not null
          and scan.stock_no = stock.stock_no
          and scan.price is not null
        having count(*) > 0
      )
    ) as candidate
    order by candidate.rank
    limit 1
  ) as price on true
  where (p_branch_id is null or item.branch_id = p_branch_id)
    and log.usage_date between p_from and p_to
    and log.usage_quantity > 0

  order by 3, 4, 6;
end;
$$;

revoke all on function private.branch_stock_movements(uuid, date, date) from public, anon, authenticated;

-- Branch Admin: own branch only
create function public.branch_admin_list_stock_movements(p_session_token uuid, p_from date, p_to date)
returns table (
  movement_date date,
  movement text,
  stock_inventory_id uuid,
  stock_no text,
  item_description text,
  unit_of_measure text,
  category text,
  quantity numeric,
  unit_price numeric,
  total_price numeric,
  price_source text,
  reference text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select branch_admin.branch_id
  into v_branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as branch_admin
    on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  return query
  select m.movement_date, m.movement, m.stock_inventory_id, m.stock_no, m.item_description,
    m.unit_of_measure, m.category, m.quantity, m.unit_price, m.total_price, m.price_source, m.reference
  from private.branch_stock_movements(v_branch_id, p_from, p_to) as m;
end;
$$;

-- TAFI Admin / Accountant: one branch, or every branch when p_branch_id is null
create function public.tafi_admin_list_branch_stock_movements(
  p_session_token uuid,
  p_branch_id uuid,
  p_from date,
  p_to date
)
returns table (
  branch_id uuid,
  branch_name text,
  movement_date date,
  movement text,
  stock_inventory_id uuid,
  stock_no text,
  item_description text,
  unit_of_measure text,
  category text,
  quantity numeric,
  unit_price numeric,
  total_price numeric,
  price_source text,
  reference text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);
  if p_branch_id is not null and not exists (select 1 from public.branch as b where b.id = p_branch_id) then
    raise exception 'Selected branch was not found';
  end if;

  return query
  select * from private.branch_stock_movements(p_branch_id, p_from, p_to);
end;
$$;

revoke all on function public.branch_admin_list_stock_movements(uuid, date, date) from public, anon;
revoke all on function public.tafi_admin_list_branch_stock_movements(uuid, uuid, date, date) from public, anon;
grant execute on function public.branch_admin_list_stock_movements(uuid, date, date) to authenticated;
grant execute on function public.tafi_admin_list_branch_stock_movements(uuid, uuid, date, date) to authenticated;
