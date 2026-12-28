-- TAFI Admin: make a HOITF for a branch without a branch request.
--
-- When the Branch Admin is off duty and could not send the request, the TAFI Admin can enter the
-- items that were given to the branch. One save makes a delivered HOITF with the next number and,
-- for every item, does what private.hoitf_add_delivered_item already does for a missed line: takes
-- the quantity out of TAFI stock (oldest batch first), prices it, and records it for the branch as
-- delivered and received (inventory, stock-in, stock card, delivery records).
-- Everything is saved together: if one item cannot be given, nothing is saved.

alter table public.tafi_stock_request_preparations
  add column if not exists created_without_request boolean not null default false,
  add column if not exists direct_note text;

-- The note written on each line's records says where it came from.
do $mig$
declare
  v_def text := pg_get_functiondef('private.hoitf_add_delivered_item(uuid, uuid, text, bigint, text)'::regprocedure);
  v_old text := 'concat_ws('': '', ''Added to the HOITF after delivery'', v_note)';
  v_new text := 'concat_ws('': '', case when v_preparation.created_without_request then ''Entered by the TAFI Admin, no branch request'' else ''Added to the HOITF after delivery'' end, v_note)';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 2 then
    raise exception 'hoitf_add_delivered_item is not as expected';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$mig$;

-- p_id is made by the screen, so pressing Save twice (or again after a lost connection) cannot
-- give the items twice: the second call returns the number of the HOITF already saved.
create function private.hoitf_create_without_request(
  p_admin uuid, p_id uuid, p_branch_id uuid, p_items jsonb, p_note text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := left(nullif(btrim(p_note), ''), 300);
  v_existing public.tafi_stock_request_preparations%rowtype;
  v_item record;
begin
  if p_id is null then
    raise exception 'The HOITF id is missing.';
  end if;
  if not exists (select 1 from public.branch where id = p_branch_id) then
    raise exception 'Choose the branch.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item.';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'A HOITF can have at most 200 items.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into v_existing from public.tafi_stock_request_preparations where id = p_id;
  if found then
    if not v_existing.created_without_request or v_existing.branch_id <> p_branch_id then
      raise exception 'This HOITF was already saved for something else.';
    end if;
    if exists (
      (select btrim(value->>'barcode'), (value->>'quantity')::numeric from jsonb_array_elements(p_items)
       except select item.barcode, item.quantity::numeric from public.tafi_stock_request_preparation_items as item where item.preparation_id = p_id)
      union all
      (select item.barcode, item.quantity::numeric from public.tafi_stock_request_preparation_items as item where item.preparation_id = p_id
       except select btrim(value->>'barcode'), (value->>'quantity')::numeric from jsonb_array_elements(p_items))
    ) then
      raise exception 'HOITF % was already saved with the items you entered before. Close this form, then open that HOITF to change it.',
        public.tafi_admin_allocate_hoitf_number(p_id);
    end if;
    return public.tafi_admin_allocate_hoitf_number(p_id);
  end if;

  -- Its trigger gives the next HOITF number.
  insert into public.tafi_stock_request_preparations (
    id, branch_id, request_date, status, started_by_tafi_admin_id, delivered_at, created_without_request, direct_note)
  values (p_id, p_branch_id, (now() at time zone 'Asia/Manila')::date, 'delivered', p_admin, now(), true, v_note);

  -- Same order every time, so two saves at once cannot block each other.
  for v_item in
    select btrim(value->>'barcode') as barcode, (value->>'quantity')::numeric as quantity
    from jsonb_array_elements(p_items)
    order by 1
  loop
    if v_item.quantity is null or v_item.quantity <> trunc(v_item.quantity) then
      raise exception 'The quantity must be a whole number greater than zero.';
    end if;
    perform private.hoitf_add_delivered_item(p_admin, p_id, v_item.barcode, v_item.quantity::bigint, v_note);
  end loop;

  return public.tafi_admin_allocate_hoitf_number(p_id);
end;
$$;
revoke all on function private.hoitf_create_without_request(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;

create function public.tafi_admin_create_hoitf_without_request(
  p_session_token uuid, p_id uuid, p_branch_id uuid, p_items jsonb, p_note text default null)
returns text
language sql
security definer
set search_path = ''
as $$
  select private.hoitf_create_without_request(
    private.tafi_admin_id_for(p_session_token), p_id, p_branch_id, p_items, p_note);
$$;
revoke all on function public.tafi_admin_create_hoitf_without_request(uuid, uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.tafi_admin_create_hoitf_without_request(uuid, uuid, uuid, jsonb, text) to authenticated;

-- HOITF list: whether it was made without a request.
drop function public.tafi_admin_list_hoitf_numbers(uuid);
create function public.tafi_admin_list_hoitf_numbers(p_session_token uuid)
returns table (
  preparation_id uuid, hoitf_number text, branch_name text, request_date date, status text,
  assigned_at timestamptz, stock_no text, category text, item_description text, unit_of_measure text,
  quantity bigint, unit_price numeric, barcode text, item_id uuid, added_after_delivery_at timestamptz,
  added_note text, created_without_request boolean, direct_note text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);

  return query
  select number.preparation_id,
         format('%s-%s', number.hoitf_year, number.hoitf_sequence),
         branch.name,
         preparation.request_date,
         preparation.status,
         number.assigned_at,
         item.stock_no,
         item.category,
         item.item_description,
         item.unit_of_measure,
         item.quantity,
         item.unit_price,
         item.barcode,
         item.id,
         item.added_after_delivery_at,
         item.added_note,
         preparation.created_without_request,
         preparation.direct_note
  from public.tafi_admin_hoitf_numbers as number
  join public.tafi_stock_request_preparations as preparation
    on preparation.id = number.preparation_id
  join public.branch as branch
    on branch.id = preparation.branch_id
  left join public.tafi_stock_request_preparation_items as item
    on item.preparation_id = number.preparation_id
  order by number.assigned_at, number.hoitf_year, number.hoitf_sequence,
           item.added_after_delivery_at nulls first, item.stock_no, item.barcode;
end;
$$;
revoke all on function public.tafi_admin_list_hoitf_numbers(uuid) from public, anon;
grant execute on function public.tafi_admin_list_hoitf_numbers(uuid) to authenticated;
