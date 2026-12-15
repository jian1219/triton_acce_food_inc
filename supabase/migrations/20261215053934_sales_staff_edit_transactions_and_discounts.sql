-- TAFI Admin and Accountant may correct a branch's GCash, Food Panda and sales discount rows.
-- Only the Branch Admin adds them. Session and branch checks reuse
-- public.tafi_admin_assert_sales_branch, which accepts TAFI Admin or Accountant sessions.

create or replace function public.tafi_admin_update_branch_gcash_transaction(
  p_session_token uuid,
  p_branch_id uuid,
  p_transaction_id uuid,
  p_date date,
  p_gcash_time text,
  p_reference_no text,
  p_sales_invoice text,
  p_amount numeric,
  p_reference text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_sales_branch(p_session_token, p_branch_id);
  if p_transaction_id is null or p_date is null then
    raise exception 'Select a GCash transaction and enter a transaction date';
  end if;
  if p_amount is null or p_amount < 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount of zero or greater with up to two decimal places';
  end if;

  update public.gcash_transaction as transaction_entry
  set "date" = p_date,
      gcash_time = nullif(btrim(p_gcash_time), ''),
      reference_no = nullif(btrim(p_reference_no), ''),
      sales_invoice = nullif(btrim(p_sales_invoice), ''),
      amount = p_amount,
      reference = nullif(btrim(p_reference), '')
  where transaction_entry.id = p_transaction_id
    and transaction_entry.branch_id = p_branch_id;

  if not found then
    raise exception 'GCash transaction was not found in this branch';
  end if;
  return true;
end;
$function$;

create or replace function public.tafi_admin_update_branch_food_panda_transaction(
  p_session_token uuid,
  p_branch_id uuid,
  p_transaction_id uuid,
  p_date date,
  p_food_panda text,
  p_reference_no text,
  p_sales_invoice_order_slip_no text,
  p_invoice text,
  p_amount numeric,
  p_reference text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_sales_branch(p_session_token, p_branch_id);
  if p_transaction_id is null or p_date is null then
    raise exception 'Select a Food Panda transaction and enter a transaction date';
  end if;
  if p_amount is null or p_amount < 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount of zero or greater with up to two decimal places';
  end if;

  update public.food_panda_transaction as transaction_entry
  set "date" = p_date,
      food_panda = nullif(btrim(p_food_panda), ''),
      reference_no = nullif(btrim(p_reference_no), ''),
      sales_invoice_order_slip_no = nullif(btrim(p_sales_invoice_order_slip_no), ''),
      invoice = nullif(btrim(p_invoice), ''),
      amount = p_amount,
      reference = nullif(btrim(p_reference), '')
  where transaction_entry.id = p_transaction_id
    and transaction_entry.branch_id = p_branch_id;

  if not found then
    raise exception 'Food Panda transaction was not found in this branch';
  end if;
  return true;
end;
$function$;

create or replace function public.tafi_admin_update_branch_sales_discount(
  p_session_token uuid,
  p_branch_id uuid,
  p_discount_id uuid,
  p_date date,
  p_type text,
  p_name text,
  p_sales_invoice text,
  p_billing text,
  p_consigment text,
  p_gross numeric,
  p_customer_count_per_order integer,
  p_no_person_granted_discount integer
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_customer_count_per_order integer;
  v_no_person_granted_discount integer;
begin
  perform public.tafi_admin_assert_sales_branch(p_session_token, p_branch_id);
  if p_discount_id is null or p_date is null or p_type is null
    or p_type not in ('Senior Citizen', 'PWD', 'Eagle''s', 'Pag-ibig', 'Loyalty Card') then
    raise exception 'Select a valid sales discount and discount type';
  end if;
  if p_gross is null or p_gross < 0 or p_gross <> round(p_gross, 2) then
    raise exception 'Enter a gross amount of zero or greater with up to two decimal places';
  end if;
  if p_type in ('Eagle''s', 'Pag-ibig', 'Loyalty Card') then
    v_customer_count_per_order := null;
    v_no_person_granted_discount := null;
  else
    if p_customer_count_per_order is null or p_customer_count_per_order < 1
      or p_no_person_granted_discount is null or p_no_person_granted_discount < 0
      or p_no_person_granted_discount > p_customer_count_per_order then
      raise exception 'Enter a customer count greater than zero and a discounted-person count from zero up to the customer count';
    end if;
    v_customer_count_per_order := p_customer_count_per_order;
    v_no_person_granted_discount := p_no_person_granted_discount;
  end if;

  update public.sales_discounts as discount
  set "date" = p_date,
      "type" = p_type,
      name = nullif(btrim(p_name), ''),
      sales_invoice = nullif(btrim(p_sales_invoice), ''),
      billing = nullif(btrim(p_billing), ''),
      consigment = nullif(btrim(p_consigment), ''),
      gross = p_gross,
      customer_count_per_order = v_customer_count_per_order,
      no_person_granted_discount = v_no_person_granted_discount
  where discount.id = p_discount_id
    and discount.branch_id = p_branch_id;

  if not found then
    raise exception 'Sales discount was not found for this branch.';
  end if;
  return true;
end;
$function$;

revoke execute on function public.tafi_admin_update_branch_gcash_transaction(uuid, uuid, uuid, date, text, text, text, numeric, text) from public, anon;
revoke execute on function public.tafi_admin_update_branch_food_panda_transaction(uuid, uuid, uuid, date, text, text, text, text, numeric, text) from public, anon;
revoke execute on function public.tafi_admin_update_branch_sales_discount(uuid, uuid, uuid, date, text, text, text, text, text, numeric, integer, integer) from public, anon;
grant execute on function public.tafi_admin_update_branch_gcash_transaction(uuid, uuid, uuid, date, text, text, text, numeric, text) to authenticated;
grant execute on function public.tafi_admin_update_branch_food_panda_transaction(uuid, uuid, uuid, date, text, text, text, text, numeric, text) to authenticated;
grant execute on function public.tafi_admin_update_branch_sales_discount(uuid, uuid, uuid, date, text, text, text, text, text, numeric, integer, integer) to authenticated;
