-- TAFI Admin: every HOITF delivered to a branch (same records the Accountant sees),
-- for the delivery calendar on Branch Stock Requests.
create function public.tafi_admin_list_stock_deliveries(p_session_token uuid)
returns table (
  preparation_id uuid, hoitf_number text, branch_id uuid, branch_name text, request_date date,
  delivered_at timestamptz, received_at timestamptz, request_id uuid, stock_inventory_id uuid,
  stock_no text, item_description text, unit_of_measure text, quantity_delivered numeric,
  quantity_received numeric, unit_price numeric, amount_delivered numeric, amount_received numeric,
  receipt_note text, discrepancy_status text, discrepancy_resolution_note text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;
  return query select * from private.stock_delivery_records(null);
end;
$$;

revoke execute on function public.tafi_admin_list_stock_deliveries(uuid) from public, anon;
grant execute on function public.tafi_admin_list_stock_deliveries(uuid) to authenticated;
