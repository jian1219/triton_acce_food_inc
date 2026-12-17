-- Accounting dashboard: one call returns a month of daily target, sales and expense per branch
-- (head office excluded). Sales come from the Cash Receipts Journal, expenses from the Branch CDJ,
-- targets from the daily sales targets. For the Accountant and the TAFI Admin.

create or replace function public.finance_month_dashboard(p_session_token uuid, p_month date)
returns table(branch_id uuid, branch_name text, day date, target_sales numeric, gross_sales numeric, net_sales numeric, expense numeric)
language plpgsql stable security definer set search_path to ''
as $$
declare
  v_start date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  perform private.assert_office_session(p_session_token);
  if p_month is null then raise exception 'Select a month'; end if;

  return query
  with branches as (
    select b.id, b.name from public.branch b where b.name <> 'TAFI - HO'
  ), days as (
    select d::date as day from generate_series(v_start, v_end, interval '1 day') d
  ), sales as (
    select c.branch_id, c.date, sum(c.gross_sales) gross, sum(c.net_sales) net
    from public.cash_receipts_journal c
    where c.date between v_start and v_end
    group by c.branch_id, c.date
  ), costs as (
    select x.branch_id, x.date, sum(coalesce(x.total, 0)) total
    from public.branch_cdj x
    where x.date between v_start and v_end
    group by x.branch_id, x.date
  )
  select b.id, b.name, d.day, t.target_sales, s.gross, s.net, k.total
  from branches b
  cross join days d
  left join public.targets t on t.branch_id = b.id and t.date = d.day
  left join sales s on s.branch_id = b.id and s.date = d.day
  left join costs k on k.branch_id = b.id and k.date = d.day
  order by b.name, d.day;
end;
$$;
revoke all on function public.finance_month_dashboard(uuid, date) from public;
grant execute on function public.finance_month_dashboard(uuid, date) to authenticated;
