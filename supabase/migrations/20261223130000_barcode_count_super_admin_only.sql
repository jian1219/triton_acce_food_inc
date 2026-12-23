-- Barcode counts can only be corrected by the Super Admin (Super Admin > Inventory editor,
-- sa_set_tafi_barcode_count). TAFI Admin's Barcode Inventory count edit is turned off; stock still
-- comes in through Receive stock and goes out through deliveries as before.

create or replace function public.tafi_admin_update_stock_in_scan_count(p_session_token uuid, p_barcode text, p_scan_count bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  perform private.tafi_admin_id_for(p_session_token);
  raise exception 'Only the Super Admin can correct barcode counts.' using errcode = '42501';
end;
$$;
