-- Let the Accountant edit TRITON inventory information (same rules as TAFI Admin).

create or replace function public.accountant_update_inventory_information(
  p_session_token uuid,
  p_inventory_id uuid,
  p_stock_no text,
  p_category text,
  p_item_description text,
  p_unit_of_measure text,
  p_supplier text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_inventory public.inventory_information%rowtype;
begin
  if not exists (
    select 1
    from public.accountant_session as accountant_session
    where accountant_session.session_token = p_session_token
      and accountant_session.expires_at > now()
  ) then
    raise exception 'Accountant session is invalid or expired' using errcode = '28000';
  end if;

  if p_inventory_id is null
    or nullif(trim(p_stock_no), '') is null
    or nullif(trim(p_category), '') is null
    or nullif(trim(p_item_description), '') is null
    or nullif(trim(p_unit_of_measure), '') is null
    or nullif(trim(p_supplier), '') is null then
    raise exception 'Stock number, category, item description, unit of measure, and supplier are required';
  end if;

  select inventory.*
  into v_inventory
  from public.inventory_information as inventory
  where inventory.id = p_inventory_id
  for update;

  if not found then
    raise exception 'The inventory item does not exist.';
  end if;

  if trim(p_stock_no) is distinct from v_inventory.stock_no
    and exists (
      select 1
      from public.inventory_information as other_inventory
      where other_inventory.stock_no = trim(p_stock_no)
        and other_inventory.id <> p_inventory_id
    ) then
    raise exception 'The stock number is already assigned to another inventory item.';
  end if;

  update public.inventory_information
  set stock_no = trim(p_stock_no),
      category = trim(p_category),
      item_description = trim(p_item_description),
      unit_of_measure = trim(p_unit_of_measure),
      supplier = trim(p_supplier)
  where id = p_inventory_id;

  update public.tafi_admin_stock_in_scans as barcode
  set stock_no = trim(p_stock_no),
      item_description = trim(p_item_description),
      unit_of_measure = trim(p_unit_of_measure),
      updated_at = now()
  where barcode.stock_no = v_inventory.stock_no;

  return true;
end;
$function$;

revoke execute on function public.accountant_update_inventory_information(uuid, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.accountant_update_inventory_information(uuid, uuid, text, text, text, text, text) to authenticated;
