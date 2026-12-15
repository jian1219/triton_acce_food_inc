-- Tuna consumption is entered per DAY by the Branch Admin; weekly and monthly figures are totals
-- of the days. The table had no rows yet, so it is rebuilt with a consumption_date column.
-- consumption_month and week_no are derived from the date (weeks never cross months:
-- 1 = days 1-7, 2 = 8-14, 3 = 15-21, 4 = 22-28, 5 = 29 to month end).

drop function public.branch_admin_save_tuna_consumption_week(uuid, date, integer, jsonb);
drop function public.branch_admin_list_tuna_consumption(uuid, integer);
drop function public.tafi_admin_list_tuna_consumption(uuid, integer);
drop table public.branch_tuna_consumption;

create table public.branch_tuna_consumption (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch (id) on delete cascade,
  consumption_date date not null,
  consumption_month date generated always as ((date_trunc('month', consumption_date::timestamp))::date) stored,
  week_no smallint generated always as (least(5, (extract(day from consumption_date::timestamp)::integer - 1) / 7 + 1)::smallint) stored,
  product_id uuid not null references public.tuna_stock_product (id) on delete restrict,
  quantity_kg numeric(12, 2) not null check (quantity_kg > 0 and quantity_kg <= 100000),
  price_per_kg numeric(12, 2) not null check (price_per_kg >= 0),
  updated_by_branch_admin_id uuid references public.branch_admin (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, consumption_date, product_id)
);
create index branch_tuna_consumption_month_idx
  on public.branch_tuna_consumption (consumption_month, branch_id);

alter table public.branch_tuna_consumption enable row level security;
revoke all on public.branch_tuna_consumption from public, anon, authenticated;

drop function private.tuna_week_last_day(date, integer);

-- ---------------------------------------------------------------------------------------------
-- Branch Admin
-- ---------------------------------------------------------------------------------------------

create function public.branch_admin_list_tuna_consumption(p_session_token uuid, p_year integer)
returns table (
  id uuid,
  consumption_date date,
  consumption_month date,
  week_no smallint,
  product_id uuid,
  product_name text,
  sort_order integer,
  quantity_kg numeric,
  price_per_kg numeric,
  updated_at timestamptz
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
  select c.id, c.consumption_date, c.consumption_month, c.week_no, c.product_id, p.name, p.sort_order,
    c.quantity_kg, c.price_per_kg, c.updated_at
  from public.branch_tuna_consumption as c
  join public.tuna_stock_product as p on p.id = c.product_id
  where c.branch_id = v_branch_id
    and c.consumption_date >= make_date(p_year, 1, 1)
    and c.consumption_date < make_date(p_year + 1, 1, 1)
  order by c.consumption_date, p.sort_order, p.name;
end;
$$;

-- p_items: [{ "product_id": uuid, "quantity_kg": n }]. Replaces the whole day: products left out,
-- or with 0 / empty quantity, are removed from that day.
create function public.branch_admin_save_tuna_consumption_day(
  p_session_token uuid,
  p_date date,
  p_items jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
  v_branch_admin_id uuid;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_saved integer := 0;
begin
  select branch_admin.branch_id, branch_admin.id
  into v_branch_id, v_branch_admin_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as branch_admin
    on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  if p_date is null then
    raise exception 'Choose the date.';
  end if;
  if p_date > v_today then
    raise exception 'You cannot record consumption for a future date.';
  end if;
  if p_date < v_today - 400 then
    raise exception 'This date is too far in the past.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Enter the consumption for this day.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as i(product_id uuid)
    group by i.product_id
    having i.product_id is null or count(*) > 1
  ) then
    raise exception 'Each product can only be entered once per day.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as i(product_id uuid, quantity_kg numeric)
    where i.quantity_kg is not null
      and (i.quantity_kg < 0 or i.quantity_kg > 100000 or i.quantity_kg <> round(i.quantity_kg, 2))
  ) then
    raise exception 'Quantities must be between 0 and 100,000 kg with at most 2 decimals.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as i(product_id uuid, quantity_kg numeric)
    left join public.tuna_stock_product as p on p.id = i.product_id
    where coalesce(i.quantity_kg, 0) > 0
      and (
        p.id is null
        or (
          not p.is_active
          and not exists (
            select 1
            from public.branch_tuna_consumption as existing
            where existing.branch_id = v_branch_id
              and existing.consumption_date = p_date
              and existing.product_id = p.id
          )
        )
      )
  ) then
    raise exception 'One of the products is no longer available. Refresh and try again.';
  end if;

  delete from public.branch_tuna_consumption as c
  where c.branch_id = v_branch_id
    and c.consumption_date = p_date
    and not exists (
      select 1
      from jsonb_to_recordset(p_items) as i(product_id uuid, quantity_kg numeric)
      where i.product_id = c.product_id and coalesce(i.quantity_kg, 0) > 0
    );

  insert into public.branch_tuna_consumption as c (
    branch_id, consumption_date, product_id, quantity_kg, price_per_kg, updated_by_branch_admin_id
  )
  select v_branch_id, p_date, p.id, i.quantity_kg, p.price_per_kg, v_branch_admin_id
  from jsonb_to_recordset(p_items) as i(product_id uuid, quantity_kg numeric)
  join public.tuna_stock_product as p on p.id = i.product_id
  where coalesce(i.quantity_kg, 0) > 0
  on conflict (branch_id, consumption_date, product_id) do update
    set quantity_kg = excluded.quantity_kg,
        updated_by_branch_admin_id = excluded.updated_by_branch_admin_id,
        updated_at = now()
    where c.quantity_kg is distinct from excluded.quantity_kg;

  select count(*)::integer into v_saved
  from public.branch_tuna_consumption as c
  where c.branch_id = v_branch_id and c.consumption_date = p_date;

  return v_saved;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- TAFI Admin / Accountant
-- ---------------------------------------------------------------------------------------------

create function public.tafi_admin_list_tuna_consumption(p_session_token uuid, p_year integer)
returns table (
  id uuid,
  branch_id uuid,
  branch_name text,
  consumption_date date,
  consumption_month date,
  week_no smallint,
  product_id uuid,
  product_name text,
  sort_order integer,
  quantity_kg numeric,
  price_per_kg numeric,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);
  return query
  select c.id, c.branch_id, b.name, c.consumption_date, c.consumption_month, c.week_no, c.product_id,
    p.name, p.sort_order, c.quantity_kg, c.price_per_kg, c.updated_at
  from public.branch_tuna_consumption as c
  join public.branch as b on b.id = c.branch_id
  join public.tuna_stock_product as p on p.id = c.product_id
  where c.consumption_date >= make_date(p_year, 1, 1)
    and c.consumption_date < make_date(p_year + 1, 1, 1)
  order by b.name, c.consumption_date, p.sort_order, p.name;
end;
$$;

revoke all on function public.branch_admin_list_tuna_consumption(uuid, integer) from public, anon;
revoke all on function public.branch_admin_save_tuna_consumption_day(uuid, date, jsonb) from public, anon;
revoke all on function public.tafi_admin_list_tuna_consumption(uuid, integer) from public, anon;
grant execute on function public.branch_admin_list_tuna_consumption(uuid, integer) to authenticated;
grant execute on function public.branch_admin_save_tuna_consumption_day(uuid, date, jsonb) to authenticated;
grant execute on function public.tafi_admin_list_tuna_consumption(uuid, integer) to authenticated;
