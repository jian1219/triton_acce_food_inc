-- Fresh start (requested 2026-12-15, after the stock request reset): HOITF numbering restarts at
-- 2026-1. All earlier HOITF numbers were removed with the stock requests, so none can clash.
update public.tafi_admin_hoitf_number_sequence
set next_year = 2026, next_sequence = 1
where singleton;
