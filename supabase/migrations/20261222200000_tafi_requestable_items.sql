-- TAFI chooses which items branches can order in Request Stock.
-- inventory_information.is_requestable (default true). Branch inventory pages are not affected.

alter table public.inventory_information
  add column if not exists is_requestable boolean not null default true;

drop function if exists public.tafi_admin_list_inventory_information_with_visibility(uuid);
CREATE OR REPLACE FUNCTION public.tafi_admin_list_inventory_information_with_visibility(p_session_token uuid)
 RETURNS TABLE(inventory_id uuid, stock_no text, category text, item_description text, unit_of_measure text, supplier text, created_at timestamp with time zone, is_visible_to_branches boolean, is_requestable boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (
    select 1
    from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;

  return query
  select inventory.id,
         inventory.stock_no,
         inventory.category,
         inventory.item_description,
         inventory.unit_of_measure,
         inventory.supplier,
         inventory.created_at,
         inventory.is_visible_to_branches,
         inventory.is_requestable
  from public.inventory_information as inventory
  order by inventory.stock_no, inventory.created_at desc;
end;
$function$;
revoke all on function public.tafi_admin_list_inventory_information_with_visibility(uuid) from public, anon;
grant execute on function public.tafi_admin_list_inventory_information_with_visibility(uuid) to authenticated;

drop function if exists public.branch_admin_list_tafi_stock_items(uuid);
CREATE OR REPLACE FUNCTION public.branch_admin_list_tafi_stock_items(p_session_token uuid)
 RETURNS TABLE(stock_inventory_id uuid, stock_no text, item_description text, unit_of_measure text, category text, available numeric, branch_current_stock numeric, is_requestable boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  select stock.id,
         stock.stock_no,
         stock.item_description,
         stock.unit_of_measure,
         inventory.category,
         stock.available,
         coalesce(branch_stock.available, 0),
         inventory.is_requestable
  from public.tafi_stock_inventory as stock
  join public.inventory_information as inventory
    on inventory.id = stock.inventory_id
  left join public.branch_inventory as branch_stock
    on branch_stock.branch_id = v_branch_id
    and branch_stock.stock_inventory_id = stock.id
  where inventory.is_visible_to_branches
  order by inventory.category, stock.stock_no;
end;
$function$;
revoke all on function public.branch_admin_list_tafi_stock_items(uuid) from public, anon;
grant execute on function public.branch_admin_list_tafi_stock_items(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.branch_admin_create_stock_request(p_session_token uuid, p_stock_inventory_id uuid, p_quantity_requested numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_branch_id uuid;
  v_request_id uuid;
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
  if p_stock_inventory_id is null then
    raise exception 'A TAFI stock item is required';
  end if;
  if p_quantity_requested is null or p_quantity_requested <= 0
    or p_quantity_requested <> trunc(p_quantity_requested) then
    raise exception 'Requested quantity must be a whole number greater than zero';
  end if;
  if not exists (
    select 1
    from public.tafi_stock_inventory as stock
    join public.inventory_information as inventory
      on inventory.id = stock.inventory_id
    where stock.id = p_stock_inventory_id
      and inventory.is_visible_to_branches
      and inventory.is_requestable
  ) then
    raise exception 'This item cannot be requested. TAFI has turned off requests for it.';
  end if;

  insert into public.branch_stock_requests (
    branch_id,
    stock_inventory_id,
    quantity_requested_base,
    quantity_buffer,
    quantity_requested,
    branch_current_stock
  )
  values (
    v_branch_id,
    p_stock_inventory_id,
    p_quantity_requested,
    0,
    p_quantity_requested,
    coalesce((
      select branch_stock.available
      from public.branch_inventory as branch_stock
      where branch_stock.branch_id = v_branch_id
        and branch_stock.stock_inventory_id = p_stock_inventory_id
    ), 0)
  )
  returning id into v_request_id;

  return v_request_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.branch_admin_create_stock_request_batch(p_session_token uuid, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_branch_id uuid;
  v_request_group_id uuid;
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
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'At least one stock request item is required';
  end if;
  if jsonb_array_length(p_items) = 0 then
    raise exception 'At least one stock request item is required';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as item(
      stock_inventory_id uuid,
      quantity_requested numeric,
      quantity_buffer numeric
    )
    where item.stock_inventory_id is null
      or item.quantity_requested is null
      or item.quantity_requested <= 0
      or item.quantity_requested <> trunc(item.quantity_requested)
      or coalesce(item.quantity_buffer, 0) < 0
      or coalesce(item.quantity_buffer, 0) <> trunc(coalesce(item.quantity_buffer, 0))
  ) then
    raise exception 'Each request item needs a stock item, a positive whole-number requested quantity, and a nonnegative whole-number buffer';
  end if;

  if exists (
    select item.stock_inventory_id
    from jsonb_to_recordset(p_items) as item(
      stock_inventory_id uuid,
      quantity_requested numeric,
      quantity_buffer numeric
    )
    group by item.stock_inventory_id
    having count(*) > 1
  ) then
    raise exception 'A stock item can only appear once in each request';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as item(
      stock_inventory_id uuid,
      quantity_requested numeric,
      quantity_buffer numeric
    )
    left join public.tafi_stock_inventory as stock
      on stock.id = item.stock_inventory_id
    where stock.id is null
  ) then
    raise exception 'A selected TAFI stock item no longer exists';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as item(
      stock_inventory_id uuid,
      quantity_requested numeric,
      quantity_buffer numeric
    )
    join public.tafi_stock_inventory as stock
      on stock.id = item.stock_inventory_id
    join public.inventory_information as inventory
      on inventory.id = stock.inventory_id
    where not (inventory.is_visible_to_branches and inventory.is_requestable)
  ) then
    raise exception 'Some items cannot be requested. TAFI has turned off requests for them. Remove them and try again.';
  end if;

  v_request_group_id := gen_random_uuid();

  insert into public.branch_stock_requests (
    request_group_id,
    branch_id,
    stock_inventory_id,
    quantity_requested_base,
    quantity_buffer,
    quantity_requested,
    branch_current_stock
  )
  select v_request_group_id,
         v_branch_id,
         item.stock_inventory_id,
         item.quantity_requested,
         coalesce(item.quantity_buffer, 0),
         item.quantity_requested + coalesce(item.quantity_buffer, 0),
         coalesce(branch_stock.available, 0)
  from jsonb_to_recordset(p_items) as item(
    stock_inventory_id uuid,
    quantity_requested numeric,
    quantity_buffer numeric
  )
  left join public.branch_inventory as branch_stock
    on branch_stock.branch_id = v_branch_id
    and branch_stock.stock_inventory_id = item.stock_inventory_id;

  return v_request_group_id;
end;
$function$;

create or replace function public.tafi_admin_set_inventory_requestable(
  p_session_token uuid,
  p_inventory_ids uuid[],
  p_is_requestable boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer;
begin
  if not exists (
    select 1
    from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;

  if p_inventory_ids is null or cardinality(p_inventory_ids) = 0 or p_is_requestable is null then
    raise exception 'Choose at least one item and whether branches can request it';
  end if;

  update public.inventory_information as inventory
  set is_requestable = p_is_requestable
  where inventory.id = any(p_inventory_ids);

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.tafi_admin_set_inventory_requestable(uuid, uuid[], boolean) from public, anon;
grant execute on function public.tafi_admin_set_inventory_requestable(uuid, uuid[], boolean) to authenticated;
