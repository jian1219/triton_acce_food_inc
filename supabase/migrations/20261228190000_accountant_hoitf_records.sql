-- Accountant > HOITF Records: every HOITF number with its form (read only), the same as TAFI Admin
-- sees, plus the Branch Admin's name for the printed form's "Received by".
create function public.accountant_list_hoitf_records(p_session_token uuid)
returns table (
  preparation_id uuid, hoitf_number text, branch_name text, status text, assigned_at timestamptz,
  delivered_at timestamptz, created_without_request boolean, direct_note text, branch_admin_name text,
  item_id uuid, stock_no text, item_description text, unit_of_measure text, quantity bigint,
  unit_price numeric, added_after_delivery_at timestamptz, added_note text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.accountant_id_for(p_session_token);
  return query
  select number.preparation_id, format('%s-%s', number.hoitf_year, number.hoitf_sequence),
         branch.name::text, preparation.status, number.assigned_at, preparation.delivered_at,
         preparation.created_without_request, preparation.direct_note,
         (select admin.name::text from public.branch_admin as admin
          where admin.branch_id = branch.id order by admin.created_at desc limit 1),
         item.id, item.stock_no, item.item_description, item.unit_of_measure, item.quantity,
         item.unit_price, item.added_after_delivery_at, item.added_note
  from public.tafi_admin_hoitf_numbers as number
  join public.tafi_stock_request_preparations as preparation on preparation.id = number.preparation_id
  join public.branch as branch on branch.id = preparation.branch_id
  left join public.tafi_stock_request_preparation_items as item on item.preparation_id = number.preparation_id
  order by number.hoitf_year desc, number.hoitf_sequence desc,
           item.added_after_delivery_at nulls first, item.stock_no, item.barcode;
end;
$$;
revoke all on function public.accountant_list_hoitf_records(uuid) from public, anon;
grant execute on function public.accountant_list_hoitf_records(uuid) to authenticated;
