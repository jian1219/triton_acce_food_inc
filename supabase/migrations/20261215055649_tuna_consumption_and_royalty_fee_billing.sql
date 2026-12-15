-- Tuna stock consumption and monthly royalty fee billing
-- (from "Monthly Tuna Stocks & Royalty Fee Billing.xlsx").
--
-- 1. Tuna price list (PRICE/KG per product), kept by TAFI Admin / Accountant.
-- 2. Weekly tuna consumption: the Branch Admin enters the total kg used per product for each
--    week of a month. Weeks never cross months: week 1 = days 1-7, 2 = 8-14, 3 = 15-21,
--    4 = 22-28, 5 = 29 to month end. The price per kg is saved with each line, so later price
--    changes do not rewrite past weeks. TAFI Admin and Accountant see every branch.
-- 3. Monthly royalty fee billing per branch: TAFI Admin / Accountant enter the subtotal and pick
--    the royalty rate (3% or 1.5%); the 20% check / 80% cash split, VAT, EWT and amounts due are
--    computed from those two inputs. Payment details (check no., ref no., status, remarks) are
--    stored for both portions.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table public.tuna_stock_product (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  price_per_kg numeric(12, 2) not null default 0 check (price_per_kg >= 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index tuna_stock_product_name_key on public.tuna_stock_product (lower(btrim(name)));

insert into public.tuna_stock_product (name, price_per_kg, sort_order) values
  ('Panga', 180, 10),
  ('Belly', 300, 20),
  ('Bagaybay', 190, 30),
  ('Portion', 320, 40),
  ('Steak', 350, 50),
  ('Loins', 380, 60),
  ('Pompano', 260, 70),
  ('Head', 130, 80),
  ('Sisig', 38, 90),
  ('Buntot', 140, 100),
  ('Nuggets', 38, 110),
  ('Tendon', 250, 120),
  ('Dynamite', 58, 130);

create table public.branch_tuna_consumption (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch (id) on delete cascade,
  consumption_month date not null
    check (consumption_month = date_trunc('month', consumption_month)::date),
  week_no smallint not null check (week_no between 1 and 5),
  product_id uuid not null references public.tuna_stock_product (id) on delete restrict,
  quantity_kg numeric(12, 2) not null check (quantity_kg > 0 and quantity_kg <= 100000),
  price_per_kg numeric(12, 2) not null check (price_per_kg >= 0),
  updated_by_branch_admin_id uuid references public.branch_admin (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, consumption_month, week_no, product_id)
);
create index branch_tuna_consumption_month_idx
  on public.branch_tuna_consumption (consumption_month, branch_id);

create table public.branch_royalty_fee_billing (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch (id) on delete cascade,
  billing_month date not null check (billing_month = date_trunc('month', billing_month)::date),
  subtotal numeric(14, 2) not null check (subtotal >= 0 and subtotal <= 999999999999),
  royalty_rate numeric(6, 4) not null check (royalty_rate in (0.03, 0.015)),
  check_no text check (length(check_no) <= 80),
  check_ref_no text check (length(check_ref_no) <= 80),
  check_status text not null default 'pending'
    check (check_status in ('pending', 'deposited', 'cleared')),
  check_remarks text check (length(check_remarks) <= 300),
  cash_ref_no text check (length(cash_ref_no) <= 80),
  cash_status text not null default 'pending'
    check (cash_status in ('pending', 'deposited', 'cleared')),
  cash_remarks text check (length(cash_remarks) <= 300),
  notes text check (length(notes) <= 1000),
  updated_by_role text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, billing_month)
);

alter table public.tuna_stock_product enable row level security;
alter table public.branch_tuna_consumption enable row level security;
alter table public.branch_royalty_fee_billing enable row level security;
revoke all on public.tuna_stock_product, public.branch_tuna_consumption,
  public.branch_royalty_fee_billing from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

-- Returns 'TAFI Admin' or 'Accountant' for a valid session, otherwise raises.
create function private.finance_session_role(p_session_token uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.tafi_admin_session as s
    where s.session_token = p_session_token and s.expires_at > now()
  ) then
    return 'TAFI Admin';
  end if;
  if exists (
    select 1 from public.accountant_session as s
    where s.session_token = p_session_token and s.expires_at > now()
  ) then
    return 'Accountant';
  end if;
  raise exception 'TAFI Admin or Accountant session is invalid or expired' using errcode = '28000';
end;
$$;

-- Last day number of a consumption week (week 5 runs to the end of the month).
create function private.tuna_week_last_day(p_month date, p_week_no integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_week_no = 5
      then extract(day from (p_month + interval '1 month' - interval '1 day'))::integer
    else p_week_no * 7
  end;
$$;

revoke all on function private.finance_session_role(uuid) from public, anon, authenticated;
revoke all on function private.tuna_week_last_day(date, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Branch Admin: weekly tuna consumption
-- ---------------------------------------------------------------------------------------------

create function public.branch_admin_list_tuna_products(p_session_token uuid)
returns table (id uuid, name text, price_per_kg numeric, sort_order integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.branch_admin_session as s
    where s.session_token = p_session_token and s.expires_at > now()
  ) then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;

  return query
  select p.id, p.name, p.price_per_kg, p.sort_order
  from public.tuna_stock_product as p
  where p.is_active
  order by p.sort_order, p.name;
end;
$$;

create function public.branch_admin_list_tuna_consumption(p_session_token uuid, p_year integer)
returns table (
  id uuid,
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
  select c.id, c.consumption_month, c.week_no, c.product_id, p.name, p.sort_order,
    c.quantity_kg, c.price_per_kg, c.updated_at
  from public.branch_tuna_consumption as c
  join public.tuna_stock_product as p on p.id = c.product_id
  where c.branch_id = v_branch_id
    and c.consumption_month >= make_date(p_year, 1, 1)
    and c.consumption_month < make_date(p_year + 1, 1, 1)
  order by c.consumption_month, c.week_no, p.sort_order, p.name;
end;
$$;

-- p_items: [{ "product_id": uuid, "quantity_kg": n }]. Replaces the whole week: products left
-- out, or with 0 / empty quantity, are removed from that week.
create function public.branch_admin_save_tuna_consumption_week(
  p_session_token uuid,
  p_month date,
  p_week_no integer,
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
  v_month date := date_trunc('month', p_month)::date;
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

  if p_month is null or p_week_no is null or p_week_no not between 1 and 5 then
    raise exception 'Choose a month and a week (1 to 5).';
  end if;
  if p_week_no = 5 and private.tuna_week_last_day(v_month, 5) < 29 then
    raise exception 'This month has no week 5.';
  end if;
  if v_month + (p_week_no - 1) * 7 > v_today then
    raise exception 'You cannot record consumption for a week that has not started yet.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Enter the consumption for this week.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as i(product_id uuid)
    group by i.product_id
    having i.product_id is null or count(*) > 1
  ) then
    raise exception 'Each product can only be entered once per week.';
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
              and existing.consumption_month = v_month
              and existing.week_no = p_week_no
              and existing.product_id = p.id
          )
        )
      )
  ) then
    raise exception 'One of the products is no longer available. Refresh and try again.';
  end if;

  delete from public.branch_tuna_consumption as c
  where c.branch_id = v_branch_id
    and c.consumption_month = v_month
    and c.week_no = p_week_no
    and not exists (
      select 1
      from jsonb_to_recordset(p_items) as i(product_id uuid, quantity_kg numeric)
      where i.product_id = c.product_id and coalesce(i.quantity_kg, 0) > 0
    );

  insert into public.branch_tuna_consumption as c (
    branch_id, consumption_month, week_no, product_id, quantity_kg, price_per_kg,
    updated_by_branch_admin_id
  )
  select v_branch_id, v_month, p_week_no, p.id, i.quantity_kg, p.price_per_kg, v_branch_admin_id
  from jsonb_to_recordset(p_items) as i(product_id uuid, quantity_kg numeric)
  join public.tuna_stock_product as p on p.id = i.product_id
  where coalesce(i.quantity_kg, 0) > 0
  on conflict (branch_id, consumption_month, week_no, product_id) do update
    set quantity_kg = excluded.quantity_kg,
        updated_by_branch_admin_id = excluded.updated_by_branch_admin_id,
        updated_at = now()
    where c.quantity_kg is distinct from excluded.quantity_kg;

  select count(*)::integer into v_saved
  from public.branch_tuna_consumption as c
  where c.branch_id = v_branch_id and c.consumption_month = v_month and c.week_no = p_week_no;

  return v_saved;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- TAFI Admin / Accountant: price list and consumption review
-- ---------------------------------------------------------------------------------------------

create function public.tafi_admin_list_tuna_products(p_session_token uuid)
returns table (id uuid, name text, price_per_kg numeric, sort_order integer, is_active boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);
  return query
  select p.id, p.name, p.price_per_kg, p.sort_order, p.is_active
  from public.tuna_stock_product as p
  order by p.sort_order, p.name;
end;
$$;

-- p_product_id null adds a product. The new price applies to weeks saved from now on.
create function public.tafi_admin_save_tuna_product(
  p_session_token uuid,
  p_product_id uuid,
  p_name text,
  p_price_per_kg numeric,
  p_sort_order integer,
  p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  perform private.finance_session_role(p_session_token);

  if length(v_name) not between 1 and 80 then
    raise exception 'Enter a product name (up to 80 characters).';
  end if;
  if p_price_per_kg is null or p_price_per_kg < 0 or p_price_per_kg > 1000000
    or p_price_per_kg <> round(p_price_per_kg, 2) then
    raise exception 'Enter a price per kg between 0 and 1,000,000 with at most 2 decimals.';
  end if;
  if exists (
    select 1 from public.tuna_stock_product as p
    where lower(btrim(p.name)) = lower(v_name)
      and p.id is distinct from p_product_id
  ) then
    raise exception 'A product with this name already exists.';
  end if;

  if p_product_id is null then
    insert into public.tuna_stock_product (name, price_per_kg, sort_order, is_active)
    values (
      v_name,
      p_price_per_kg,
      coalesce(p_sort_order, (select coalesce(max(p.sort_order), 0) + 10 from public.tuna_stock_product as p)),
      coalesce(p_is_active, true)
    )
    returning id into v_id;
  else
    update public.tuna_stock_product as p
    set name = v_name,
        price_per_kg = p_price_per_kg,
        sort_order = coalesce(p_sort_order, p.sort_order),
        is_active = coalesce(p_is_active, p.is_active),
        updated_at = now()
    where p.id = p_product_id
    returning p.id into v_id;
    if v_id is null then
      raise exception 'Product was not found.';
    end if;
  end if;

  return v_id;
end;
$$;

create function public.tafi_admin_list_tuna_consumption(p_session_token uuid, p_year integer)
returns table (
  id uuid,
  branch_id uuid,
  branch_name text,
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
  select c.id, c.branch_id, b.name, c.consumption_month, c.week_no, c.product_id, p.name,
    p.sort_order, c.quantity_kg, c.price_per_kg, c.updated_at
  from public.branch_tuna_consumption as c
  join public.branch as b on b.id = c.branch_id
  join public.tuna_stock_product as p on p.id = c.product_id
  where c.consumption_month >= make_date(p_year, 1, 1)
    and c.consumption_month < make_date(p_year + 1, 1, 1)
  order by b.name, c.consumption_month, c.week_no, p.sort_order, p.name;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- TAFI Admin / Accountant: monthly royalty fee billing
-- ---------------------------------------------------------------------------------------------

-- One row per branch and month of the year, billed or not, with that month's CRJ sales as a
-- reference for the subtotal.
create function public.tafi_admin_list_royalty_fee_billings(p_session_token uuid, p_year integer)
returns table (
  branch_id uuid,
  branch_name text,
  billing_month date,
  billing_id uuid,
  subtotal numeric,
  royalty_rate numeric,
  check_no text,
  check_ref_no text,
  check_status text,
  check_remarks text,
  cash_ref_no text,
  cash_status text,
  cash_remarks text,
  notes text,
  updated_by_role text,
  updated_at timestamptz,
  crj_net_sales numeric,
  crj_gross_sales numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);
  if p_year is null or p_year not between 2000 and 2200 then
    raise exception 'Choose a valid year.';
  end if;

  return query
  with months as (
    select generate_series(make_date(p_year, 1, 1), make_date(p_year, 12, 1), interval '1 month')::date as m
  ),
  sales as (
    select j.branch_id, date_trunc('month', j.date)::date as m,
      sum(j.net_sales) as net_sales, sum(j.gross_sales) as gross_sales
    from public.cash_receipts_journal as j
    where j.date >= make_date(p_year, 1, 1) and j.date < make_date(p_year + 1, 1, 1)
    group by 1, 2
  )
  select b.id, b.name, months.m, f.id, f.subtotal, f.royalty_rate, f.check_no, f.check_ref_no,
    f.check_status, f.check_remarks, f.cash_ref_no, f.cash_status, f.cash_remarks, f.notes,
    f.updated_by_role, f.updated_at, coalesce(s.net_sales, 0), coalesce(s.gross_sales, 0)
  from public.branch as b
  cross join months
  left join public.branch_royalty_fee_billing as f
    on f.branch_id = b.id and f.billing_month = months.m
  left join sales as s
    on s.branch_id = b.id and s.m = months.m
  order by b.name, months.m;
end;
$$;

create function public.tafi_admin_save_royalty_fee_billing(
  p_session_token uuid,
  p_branch_id uuid,
  p_billing_month date,
  p_subtotal numeric,
  p_royalty_rate numeric,
  p_check_no text,
  p_check_ref_no text,
  p_check_status text,
  p_check_remarks text,
  p_cash_ref_no text,
  p_cash_status text,
  p_cash_remarks text,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_month date := date_trunc('month', p_billing_month)::date;
  v_id uuid;
begin
  v_role := private.finance_session_role(p_session_token);

  if p_branch_id is null or not exists (select 1 from public.branch as b where b.id = p_branch_id) then
    raise exception 'Selected branch was not found';
  end if;
  if p_billing_month is null then
    raise exception 'Choose the billing month.';
  end if;
  if p_subtotal is null or p_subtotal < 0 or p_subtotal > 999999999999
    or p_subtotal <> round(p_subtotal, 2) then
    raise exception 'Enter a subtotal of 0 or more with at most 2 decimals.';
  end if;
  if p_royalty_rate is null or p_royalty_rate not in (0.03, 0.015) then
    raise exception 'Royalty rate must be 3%% or 1.5%%.';
  end if;
  if coalesce(p_check_status, 'pending') not in ('pending', 'deposited', 'cleared')
    or coalesce(p_cash_status, 'pending') not in ('pending', 'deposited', 'cleared') then
    raise exception 'Status must be Pending, Deposited or Cleared.';
  end if;
  if length(btrim(coalesce(p_check_no, ''))) > 80 or length(btrim(coalesce(p_check_ref_no, ''))) > 80
    or length(btrim(coalesce(p_cash_ref_no, ''))) > 80 then
    raise exception 'Check and reference numbers can be up to 80 characters.';
  end if;
  if length(btrim(coalesce(p_check_remarks, ''))) > 300 or length(btrim(coalesce(p_cash_remarks, ''))) > 300 then
    raise exception 'Remarks can be up to 300 characters.';
  end if;
  if length(btrim(coalesce(p_notes, ''))) > 1000 then
    raise exception 'Notes can be up to 1,000 characters.';
  end if;

  insert into public.branch_royalty_fee_billing as f (
    branch_id, billing_month, subtotal, royalty_rate, check_no, check_ref_no, check_status,
    check_remarks, cash_ref_no, cash_status, cash_remarks, notes, updated_by_role
  )
  values (
    p_branch_id, v_month, p_subtotal, p_royalty_rate,
    nullif(btrim(p_check_no), ''), nullif(btrim(p_check_ref_no), ''),
    coalesce(p_check_status, 'pending'), nullif(btrim(p_check_remarks), ''),
    nullif(btrim(p_cash_ref_no), ''), coalesce(p_cash_status, 'pending'),
    nullif(btrim(p_cash_remarks), ''), nullif(btrim(p_notes), ''), v_role
  )
  on conflict (branch_id, billing_month) do update
    set subtotal = excluded.subtotal,
        royalty_rate = excluded.royalty_rate,
        check_no = excluded.check_no,
        check_ref_no = excluded.check_ref_no,
        check_status = excluded.check_status,
        check_remarks = excluded.check_remarks,
        cash_ref_no = excluded.cash_ref_no,
        cash_status = excluded.cash_status,
        cash_remarks = excluded.cash_remarks,
        notes = excluded.notes,
        updated_by_role = excluded.updated_by_role,
        updated_at = now()
  returning f.id into v_id;

  return v_id;
end;
$$;

create function public.tafi_admin_delete_royalty_fee_billing(p_session_token uuid, p_billing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.finance_session_role(p_session_token);
  delete from public.branch_royalty_fee_billing as f where f.id = p_billing_id;
  if not found then
    raise exception 'Billing was not found.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------

revoke all on function public.branch_admin_list_tuna_products(uuid) from public, anon;
revoke all on function public.branch_admin_list_tuna_consumption(uuid, integer) from public, anon;
revoke all on function public.branch_admin_save_tuna_consumption_week(uuid, date, integer, jsonb) from public, anon;
revoke all on function public.tafi_admin_list_tuna_products(uuid) from public, anon;
revoke all on function public.tafi_admin_save_tuna_product(uuid, uuid, text, numeric, integer, boolean) from public, anon;
revoke all on function public.tafi_admin_list_tuna_consumption(uuid, integer) from public, anon;
revoke all on function public.tafi_admin_list_royalty_fee_billings(uuid, integer) from public, anon;
revoke all on function public.tafi_admin_save_royalty_fee_billing(uuid, uuid, date, numeric, numeric, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.tafi_admin_delete_royalty_fee_billing(uuid, uuid) from public, anon;

grant execute on function public.branch_admin_list_tuna_products(uuid) to authenticated;
grant execute on function public.branch_admin_list_tuna_consumption(uuid, integer) to authenticated;
grant execute on function public.branch_admin_save_tuna_consumption_week(uuid, date, integer, jsonb) to authenticated;
grant execute on function public.tafi_admin_list_tuna_products(uuid) to authenticated;
grant execute on function public.tafi_admin_save_tuna_product(uuid, uuid, text, numeric, integer, boolean) to authenticated;
grant execute on function public.tafi_admin_list_tuna_consumption(uuid, integer) to authenticated;
grant execute on function public.tafi_admin_list_royalty_fee_billings(uuid, integer) to authenticated;
grant execute on function public.tafi_admin_save_royalty_fee_billing(uuid, uuid, date, numeric, numeric, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.tafi_admin_delete_royalty_fee_billing(uuid, uuid) to authenticated;
