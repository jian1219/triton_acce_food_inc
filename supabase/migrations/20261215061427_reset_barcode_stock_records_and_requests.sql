-- One-time fresh start, requested by the owner on 2026-12-15: TAFI is re-barcoding all stock and
-- the branches will submit new stock requests.
--
-- Cleared:
--   * Barcode inventory (tafi_admin_stock_in_scans) and manual stock history
--   * Stock records: stock in, stock out and the monthly summary stock record
--   * Inventory stock cards (accountant and branch) and branch stock-in / receipt history
--   * Branch stock requests, their preparations / items and assigned HOITF numbers
--   * TAFI available counts are set back to 0
--
-- Kept: inventory information (catalog), TAFI stock items and re-order levels, branch inventory,
-- the HOITF number sequence (new HOITFs continue the numbering so no document number is reused),
-- and everything outside inventory.

-- Stock requests (children first)
delete from public.branch_stock_card;
delete from public.accountant_inventory_stock_card;
delete from public.branch_stock_in_record;
delete from public.branch_stock_receipt_history;
delete from public.tafi_stock_request_preparation_items;
delete from public.branch_stock_requests;
delete from public.tafi_admin_hoitf_numbers;
delete from public.tafi_stock_request_preparations;

-- Stock records
delete from public.stock_in_records;
delete from public.stock_out_records;
delete from public.tafi_summary_stock_record;

-- Barcode inventory
delete from public.tafi_admin_stock_in_scans;
delete from public.inventory_add_manually_history;
update public.tafi_stock_inventory
set manual_available = 0, available = 0
where manual_available <> 0 or available <> 0;
