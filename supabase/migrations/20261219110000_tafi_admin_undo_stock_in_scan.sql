-- Undo the last stock-in scan(s) from the TAFI scanner app.
-- Takes p_quantity back off the barcode's count and off that day's stock-in record
-- (the record is removed when it reaches zero). Triggers on both tables keep the
-- available stock and the summary in step, as they do for a scan.

create or replace function public.tafi_admin_undo_stock_in_scan(
  p_session_token uuid,
  p_barcode text,
  p_quantity integer default 1,
  p_date date default current_date
)
returns table(barcode text, stock_no text, item_description text, unit_of_measure text, scan_count bigint)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_barcode text := btrim(p_barcode);
  v_scan public.tafi_admin_stock_in_scans%rowtype;
  v_record public.stock_in_records%rowtype;
begin
  if p_session_token is null then
    raise exception 'A valid TAFI Admin session is required.';
  end if;

  -- Same session check as tafi_admin_record_stock_in_scan.
  perform 1
  from public.tafi_admin_list_inventory_information(p_session_token);

  if v_barcode is null or v_barcode = '' then
    raise exception 'A barcode is required.';
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Undo quantity must be at least 1.';
  end if;
  if p_date is null then
    raise exception 'A stock-in date is required.';
  end if;

  select saved.* into v_scan
  from public.tafi_admin_stock_in_scans as saved
  where saved.barcode = v_barcode
  for update;
  if not found then
    raise exception 'This barcode is not in Barcode Inventory.';
  end if;

  select saved.* into v_record
  from public.stock_in_records as saved
  where saved.barcode = v_barcode and saved.date = p_date
  for update;
  if not found or v_record.stock_in_count < p_quantity then
    raise exception 'Only scans made today can be undone, and not more than were scanned in.';
  end if;
  if v_scan.scan_count < p_quantity then
    raise exception 'This barcode has only % left; it may already have been scanned out.', v_scan.scan_count;
  end if;

  if v_record.stock_in_count = p_quantity then
    delete from public.stock_in_records as saved
    where saved.barcode = v_barcode and saved.date = p_date;
  else
    update public.stock_in_records as saved
    set stock_in_count = saved.stock_in_count - p_quantity
    where saved.barcode = v_barcode and saved.date = p_date;
  end if;

  update public.tafi_admin_stock_in_scans as saved
  set scan_count = saved.scan_count - p_quantity,
      updated_at = now()
  where saved.barcode = v_barcode
  returning saved.* into v_scan;

  return query
  select v_scan.barcode, v_scan.stock_no, v_scan.item_description, v_scan.unit_of_measure, v_scan.scan_count;
end;
$function$;

revoke all on function public.tafi_admin_undo_stock_in_scan(uuid, text, integer, date) from public, anon;
grant execute on function public.tafi_admin_undo_stock_in_scan(uuid, text, integer, date) to authenticated;
