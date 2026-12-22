-- Barcode Inventory "Add manually" is removed: new stock comes in only through Receive stock
-- (Batches) or the scanner app, so every stock-in is a dated batch with a price and DR.
-- Nobody may call the old function any more.
revoke all on function public.tafi_admin_add_manual_barcode_inventory(uuid, text, uuid, bigint) from public, anon, authenticated;
