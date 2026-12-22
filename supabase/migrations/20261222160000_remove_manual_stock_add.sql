-- Stock on hand "Add manually" is removed too: stock without a barcode or batch would make the
-- count disagree with the batches. New stock comes in only through Receive stock or the scanner.
-- The history of past manual additions stays readable.
revoke all on function public.tafi_admin_add_manual_stock_inventory(uuid, uuid, numeric, date) from public, anon, authenticated;
