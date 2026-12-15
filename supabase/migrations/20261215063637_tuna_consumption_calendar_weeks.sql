-- Tuna consumption weeks are calendar weeks, Monday to Sunday, cut at the month's first and last
-- day (e.g. Feb 2026: week 1 = Feb 1 (Sun), week 2 = Feb 2-8, ... week 5 = Feb 23-28).
-- A month can have up to 6 weeks. week_no is recomputed for every saved row.

alter table public.branch_tuna_consumption drop column week_no;
alter table public.branch_tuna_consumption
  add column week_no smallint generated always as ((
    (extract(day from consumption_date::timestamp)::integer - 1
      + extract(isodow from date_trunc('month', consumption_date::timestamp))::integer - 1) / 7 + 1
  )::smallint) stored;
