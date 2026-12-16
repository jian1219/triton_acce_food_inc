-- Menu, recipes and daily menu sales: "menu sold vs stock used".
--
-- * TAFI Admin keeps one menu for all branches. Each menu item has a recipe: the stock items
--   (public.tafi_stock_inventory) one serving uses, in that stock item's unit of measure.
-- * Each branch records how many of each menu item it sold per day (e.g. Sisig: 5).
-- * Expected usage = qty sold x recipe. Actual usage = stock taken out with the phone scanner
--   (public.branch_inventory_ref_history). The report puts them side by side per stock item.
--
-- The older per-branch tables (branch_sales_recipes, ...) were never used and are left untouched.

create table public.menu_item (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  category text not null default 'Others' check (length(trim(category)) between 1 and 60),
  price numeric(12, 2) not null default 0 check (price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index menu_item_name_key on public.menu_item (lower(trim(name)));

create table public.menu_item_ingredient (
  menu_item_id uuid not null references public.menu_item (id) on delete cascade,
  stock_inventory_id uuid not null references public.tafi_stock_inventory (id) on delete restrict,
  quantity numeric(14, 4) not null check (quantity > 0),
  primary key (menu_item_id, stock_inventory_id)
);

create table public.branch_menu_sale (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch (id) on delete cascade,
  menu_item_id uuid not null references public.menu_item (id) on delete restrict,
  sale_date date not null,
  quantity integer not null check (quantity > 0 and quantity <= 100000),
  recorded_by_name text,
  updated_at timestamptz not null default now(),
  unique (branch_id, menu_item_id, sale_date)
);
create index branch_menu_sale_branch_date_idx on public.branch_menu_sale (branch_id, sale_date);

alter table public.menu_item enable row level security;
alter table public.menu_item_ingredient enable row level security;
alter table public.branch_menu_sale enable row level security;
revoke all on public.menu_item, public.menu_item_ingredient, public.branch_menu_sale from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Session helpers
-- ---------------------------------------------------------------------------------------------

create function private.menu_branch_admin(p_session_token uuid)
returns table (branch_id uuid, admin_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select admin.branch_id, admin.name
  from public.branch_admin_session s
  join public.branch_admin admin on admin.id = s.branch_admin_id
  where s.session_token = p_session_token and s.expires_at > now();
  if not found then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
end;
$$;

create function private.menu_require_tafi_admin(p_session_token uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.tafi_admin_session s
    where s.session_token = p_session_token and s.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;
end;
$$;

-- Menu with recipes. p_active_only hides items turned off.
create function private.menu_list(p_active_only boolean)
returns table (
  menu_item_id uuid, name text, category text, price numeric, is_active boolean,
  ingredients jsonb, updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.name, m.category, m.price, m.is_active,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'stock_inventory_id', s.id, 'stock_no', s.stock_no, 'item_description', s.item_description,
        'unit', s.unit_of_measure, 'quantity', i.quantity
      ) order by s.item_description)
      from public.menu_item_ingredient i
      join public.tafi_stock_inventory s on s.id = i.stock_inventory_id
      where i.menu_item_id = m.id
    ), '[]'::jsonb),
    m.updated_at
  from public.menu_item m
  where not p_active_only or m.is_active
  order by m.category, m.name
$$;

-- Menu items sold in a date range.
create function private.menu_sales_summary(p_branch_id uuid, p_start date, p_end date)
returns table (menu_item_id uuid, name text, category text, price numeric, quantity bigint, amount numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.name, m.category, m.price, sum(sale.quantity)::bigint, sum(sale.quantity * m.price)
  from public.branch_menu_sale sale
  join public.menu_item m on m.id = sale.menu_item_id
  where sale.branch_id = p_branch_id and sale.sale_date between p_start and p_end
  group by m.id, m.name, m.category, m.price
  order by sum(sale.quantity) desc, m.name
$$;

-- Expected stock usage (menu sold x recipe) vs actual (scanner stock-out), per stock item.
create function private.menu_usage_report(p_branch_id uuid, p_start date, p_end date)
returns table (
  stock_inventory_id uuid, stock_no text, item_description text, unit text,
  expected_quantity numeric, actual_quantity numeric, in_recipe boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with expected as (
    select i.stock_inventory_id, sum(sale.quantity * i.quantity) as quantity
    from public.branch_menu_sale sale
    join public.menu_item_ingredient i on i.menu_item_id = sale.menu_item_id
    where sale.branch_id = p_branch_id and sale.sale_date between p_start and p_end
    group by i.stock_inventory_id
  ),
  stock_out as (
    select s.id as stock_inventory_id,
      lower(trim(h.stock_no)) as stock_key,
      min(h.stock_no) as stock_no, min(h.description) as description, min(h.unit_of_measure) as unit,
      sum(h.stock_out_qty) as quantity
    from public.branch_inventory_ref_history h
    left join public.tafi_stock_inventory s on lower(trim(s.stock_no)) = lower(trim(h.stock_no))
    where h.branch_id = p_branch_id
      and (h.stock_out_at at time zone 'Asia/Manila')::date between p_start and p_end
    group by s.id, lower(trim(h.stock_no))
  ),
  recipe_stock as (
    select distinct stock_inventory_id from public.menu_item_ingredient
  )
  select s.id, s.stock_no, s.item_description, s.unit_of_measure,
    coalesce(e.quantity, 0), coalesce(o.quantity, 0),
    exists (select 1 from recipe_stock r where r.stock_inventory_id = s.id)
  from public.tafi_stock_inventory s
  left join expected e on e.stock_inventory_id = s.id
  left join stock_out o on o.stock_inventory_id = s.id
  where e.quantity is not null or o.quantity is not null
  union all
  -- stock taken out that is not in the TAFI stock list (branch-only items)
  select null, o.stock_no, o.description, o.unit, 0, o.quantity, false
  from stock_out o
  where o.stock_inventory_id is null
  order by 3
$$;

revoke all on function private.menu_branch_admin(uuid) from public, anon, authenticated;
revoke all on function private.menu_require_tafi_admin(uuid) from public, anon, authenticated;
revoke all on function private.menu_list(boolean) from public, anon, authenticated;
revoke all on function private.menu_sales_summary(uuid, date, date) from public, anon, authenticated;
revoke all on function private.menu_usage_report(uuid, date, date) from public, anon, authenticated;

create function private.menu_check_range(p_start date, p_end date)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 400 then
    raise exception 'Choose a valid date range (up to about a year)' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.menu_check_range(date, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- TAFI Admin: menu and recipes
-- ---------------------------------------------------------------------------------------------

create function public.tafi_admin_list_menu_items(p_session_token uuid)
returns table (
  menu_item_id uuid, name text, category text, price numeric, is_active boolean,
  ingredients jsonb, updated_at timestamptz, times_sold bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.menu_require_tafi_admin(p_session_token);
  return query
  select m.*, (select coalesce(sum(sale.quantity), 0)::bigint from public.branch_menu_sale sale where sale.menu_item_id = m.menu_item_id)
  from private.menu_list(false) m;
end;
$$;

-- Stock items that can be used as recipe ingredients.
create function public.tafi_admin_list_recipe_stock_items(p_session_token uuid)
returns table (stock_inventory_id uuid, stock_no text, item_description text, unit text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.menu_require_tafi_admin(p_session_token);
  return query
  select s.id, s.stock_no, s.item_description, s.unit_of_measure
  from public.tafi_stock_inventory s
  order by s.item_description, s.stock_no;
end;
$$;

-- Create (p_menu_item_id null) or update a menu item and replace its recipe.
-- p_ingredients: [{ "stock_inventory_id": uuid, "quantity": number }]
create function public.tafi_admin_save_menu_item(
  p_session_token uuid, p_menu_item_id uuid, p_name text, p_category text, p_price numeric,
  p_is_active boolean, p_ingredients jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_menu_item_id;
  v_name text := trim(coalesce(p_name, ''));
  v_category text := coalesce(nullif(trim(p_category), ''), 'Others');
begin
  perform private.menu_require_tafi_admin(p_session_token);
  if v_name = '' then raise exception 'Enter the menu item name' using errcode = '22023'; end if;
  if p_price is null or p_price < 0 then raise exception 'Enter a price of zero or more' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_ingredients, '[]'::jsonb)) <> 'array' then
    raise exception 'Ingredients must be a list' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb)) line
    where (line ->> 'quantity')::numeric is null or (line ->> 'quantity')::numeric <= 0
       or not exists (select 1 from public.tafi_stock_inventory s where s.id = (line ->> 'stock_inventory_id')::uuid)
  ) then
    raise exception 'Every ingredient needs a stock item and a quantity above zero' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb)))
     <> (select count(distinct line ->> 'stock_inventory_id') from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb)) line) then
    raise exception 'A stock item is listed twice in the recipe' using errcode = '22023';
  end if;
  if exists (select 1 from public.menu_item where lower(trim(name)) = lower(v_name) and id is distinct from v_id) then
    raise exception 'Another menu item already has this name' using errcode = '23505';
  end if;

  if v_id is null then
    insert into public.menu_item (name, category, price, is_active)
    values (v_name, v_category, round(p_price, 2), coalesce(p_is_active, true))
    returning id into v_id;
  else
    update public.menu_item set name = v_name, category = v_category, price = round(p_price, 2),
      is_active = coalesce(p_is_active, is_active), updated_at = now()
    where id = v_id;
    if not found then raise exception 'Menu item not found' using errcode = 'P0002'; end if;
    delete from public.menu_item_ingredient where menu_item_id = v_id;
  end if;

  insert into public.menu_item_ingredient (menu_item_id, stock_inventory_id, quantity)
  select v_id, (line ->> 'stock_inventory_id')::uuid, round((line ->> 'quantity')::numeric, 4)
  from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb)) line;

  return v_id;
end;
$$;

-- Delete a menu item that was never sold; a sold item can only be turned off.
create function public.tafi_admin_delete_menu_item(p_session_token uuid, p_menu_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.menu_require_tafi_admin(p_session_token);
  if exists (select 1 from public.branch_menu_sale where menu_item_id = p_menu_item_id) then
    raise exception 'This item already has sales. Turn it off instead so past reports stay correct.' using errcode = '23503';
  end if;
  delete from public.menu_item where id = p_menu_item_id;
end;
$$;

create function public.tafi_admin_menu_sales_summary(p_session_token uuid, p_branch_id uuid, p_start date, p_end date)
returns table (menu_item_id uuid, name text, category text, price numeric, quantity bigint, amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.menu_require_tafi_admin(p_session_token);
  perform private.menu_check_range(p_start, p_end);
  return query select * from private.menu_sales_summary(p_branch_id, p_start, p_end);
end;
$$;

create function public.tafi_admin_menu_usage_report(p_session_token uuid, p_branch_id uuid, p_start date, p_end date)
returns table (
  stock_inventory_id uuid, stock_no text, item_description text, unit text,
  expected_quantity numeric, actual_quantity numeric, in_recipe boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.menu_require_tafi_admin(p_session_token);
  perform private.menu_check_range(p_start, p_end);
  return query select * from private.menu_usage_report(p_branch_id, p_start, p_end);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Branch Admin: daily menu sales
-- ---------------------------------------------------------------------------------------------

-- Active menu with the quantity this branch recorded on the date (0 when none).
create function public.branch_admin_list_menu_sales(p_session_token uuid, p_sale_date date)
returns table (
  menu_item_id uuid, name text, category text, price numeric, ingredients jsonb,
  quantity integer, recorded_by_name text, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select b.branch_id into v_branch_id from private.menu_branch_admin(p_session_token) b;
  if p_sale_date is null then raise exception 'Choose the sales date' using errcode = '22023'; end if;
  return query
  select m.menu_item_id, m.name, m.category, m.price, m.ingredients,
    coalesce(sale.quantity, 0), sale.recorded_by_name, sale.updated_at
  from private.menu_list(false) m
  left join public.branch_menu_sale sale
    on sale.menu_item_id = m.menu_item_id and sale.branch_id = v_branch_id and sale.sale_date = p_sale_date
  -- items turned off still show on days they were sold
  where m.is_active or sale.id is not null;
end;
$$;

-- Save the day's quantities. p_lines: [{ "menu_item_id": uuid, "quantity": integer }]; 0 removes.
create function public.branch_admin_save_menu_sales(p_session_token uuid, p_sale_date date, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
  v_name text;
  v_line jsonb;
  v_quantity integer;
  v_saved integer := 0;
begin
  select b.branch_id, b.admin_name into v_branch_id, v_name from private.menu_branch_admin(p_session_token) b;
  if p_sale_date is null then raise exception 'Choose the sales date' using errcode = '22023'; end if;
  if p_sale_date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'You cannot record sales for a future date' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then
    raise exception 'Sales lines must be a list' using errcode = '22023';
  end if;

  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_quantity := coalesce((v_line ->> 'quantity')::integer, 0);
    if v_quantity < 0 or v_quantity > 100000 then
      raise exception 'Quantities must be between 0 and 100,000' using errcode = '22023';
    end if;
    if not exists (select 1 from public.menu_item where id = (v_line ->> 'menu_item_id')::uuid) then
      raise exception 'Menu item not found' using errcode = 'P0002';
    end if;
    if v_quantity = 0 then
      delete from public.branch_menu_sale
      where branch_id = v_branch_id and menu_item_id = (v_line ->> 'menu_item_id')::uuid and sale_date = p_sale_date;
    else
      insert into public.branch_menu_sale (branch_id, menu_item_id, sale_date, quantity, recorded_by_name)
      values (v_branch_id, (v_line ->> 'menu_item_id')::uuid, p_sale_date, v_quantity, v_name)
      on conflict (branch_id, menu_item_id, sale_date) do update
        set quantity = excluded.quantity, recorded_by_name = excluded.recorded_by_name, updated_at = now()
      where public.branch_menu_sale.quantity is distinct from excluded.quantity;
      v_saved := v_saved + 1;
    end if;
  end loop;
  return v_saved;
end;
$$;

create function public.branch_admin_menu_sales_summary(p_session_token uuid, p_start date, p_end date)
returns table (menu_item_id uuid, name text, category text, price numeric, quantity bigint, amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select b.branch_id into v_branch_id from private.menu_branch_admin(p_session_token) b;
  perform private.menu_check_range(p_start, p_end);
  return query select * from private.menu_sales_summary(v_branch_id, p_start, p_end);
end;
$$;

create function public.branch_admin_menu_usage_report(p_session_token uuid, p_start date, p_end date)
returns table (
  stock_inventory_id uuid, stock_no text, item_description text, unit text,
  expected_quantity numeric, actual_quantity numeric, in_recipe boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select b.branch_id into v_branch_id from private.menu_branch_admin(p_session_token) b;
  perform private.menu_check_range(p_start, p_end);
  return query select * from private.menu_usage_report(v_branch_id, p_start, p_end);
end;
$$;

do $grants$
declare
  v_signature text;
begin
  foreach v_signature in array array[
    'public.tafi_admin_list_menu_items(uuid)',
    'public.tafi_admin_list_recipe_stock_items(uuid)',
    'public.tafi_admin_save_menu_item(uuid, uuid, text, text, numeric, boolean, jsonb)',
    'public.tafi_admin_delete_menu_item(uuid, uuid)',
    'public.tafi_admin_menu_sales_summary(uuid, uuid, date, date)',
    'public.tafi_admin_menu_usage_report(uuid, uuid, date, date)',
    'public.branch_admin_list_menu_sales(uuid, date)',
    'public.branch_admin_save_menu_sales(uuid, date, jsonb)',
    'public.branch_admin_menu_sales_summary(uuid, date, date)',
    'public.branch_admin_menu_usage_report(uuid, date, date)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_signature);
    execute format('grant execute on function %s to authenticated', v_signature);
  end loop;
end;
$grants$;
