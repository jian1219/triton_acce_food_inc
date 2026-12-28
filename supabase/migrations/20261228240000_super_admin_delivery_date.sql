-- Super Admin: correct the day a HOITF was delivered, when it was marked delivered later than it
-- really went out. The time of day stays; only the date changes. It moves together:
--   * the delivery itself (delivery calendar and records of TAFI, Accountant and branch);
--   * TAFI's stock card lines of this HOITF. A line whose batch only came into TAFI stock after the
--     new date stays right after that batch came in, so the card never shows stock leaving before
--     it arrived;
--   * for lines the TAFI Admin recorded as received for the branch (HOITF without a request, items
--     added afterwards): the branch's received date and stock-in date too.
-- What the branch counted itself keeps the branch's own date. Quantities and prices do not change.
create function public.sa_change_delivery_date(p_preparation_id uuid, p_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_preparation public.tafi_stock_request_preparations;
  v_number text;
  v_branch text;
  v_new timestamptz;
  v_counted date;
  v_later integer;
begin
  perform private.require_super_admin();
  select * into v_preparation from public.tafi_stock_request_preparations p where p.id = p_preparation_id for update;
  if not found or v_preparation.status <> 'delivered' or v_preparation.delivered_at is null then
    raise exception 'This HOITF is not delivered yet' using errcode = '22023';
  end if;
  if p_date is null then
    raise exception 'Choose the delivery date' using errcode = '22023';
  end if;
  v_new := (p_date + (v_preparation.delivered_at at time zone 'Asia/Manila')::time) at time zone 'Asia/Manila';
  if v_new > now() then
    raise exception 'The delivery date cannot be in the future' using errcode = '22023';
  end if;
  if p_date < timezone('Asia/Manila', now())::date - 90 then
    raise exception 'The delivery date can be at most 90 days ago' using errcode = '22023';
  end if;
  if p_date = (v_preparation.delivered_at at time zone 'Asia/Manila')::date then
    raise exception 'This is already the delivery date' using errcode = '22023';
  end if;

  perform 1 from public.branch_stock_requests r where r.preparation_id = p_preparation_id order by r.id for update;
  select min((r.received_at at time zone 'Asia/Manila')::date) into v_counted
  from public.branch_stock_requests r
  where r.preparation_id = p_preparation_id and r.received_at is not null and r.received_by_branch_admin_id is not null;
  if v_counted < p_date then
    raise exception 'The branch already counted this delivery on %, so it cannot be later than that', to_char(v_counted, 'Mon FMDD, YYYY') using errcode = '22023';
  end if;

  update public.tafi_stock_request_preparations p set delivered_at = v_new, updated_at = now() where p.id = p_preparation_id;

  update public.branch_stock_requests r
  set delivered_at = v_new,
    received_at = case
      when r.received_at is null then null
      when r.received_by_branch_admin_id is null then v_new
      else greatest(r.received_at, v_new) end
  where r.preparation_id = p_preparation_id and r.status in ('delivered', 'received');

  update public.branch_stock_in_record record
  set date = p_date
  from public.branch_stock_requests r
  where r.id = record.request_id and r.preparation_id = p_preparation_id
    and r.received_by_branch_admin_id is null and record.date is distinct from p_date;

  select count(*) into v_later
  from public.tafi_stock_batch_movement m
  join public.tafi_stock_batch b on b.id = m.batch_id
  where m.preparation_id = p_preparation_id and m.movement_type = 'delivery' and b.received_at >= v_new;
  update public.tafi_stock_batch_movement m
  set moved_at = greatest(v_new, b.received_at + interval '1 second')
  from public.tafi_stock_batch b
  where b.id = m.batch_id and m.preparation_id = p_preparation_id and m.movement_type = 'delivery';

  select format('%s-%s', n.hoitf_year, n.hoitf_sequence) into v_number from public.tafi_admin_hoitf_numbers n where n.preparation_id = p_preparation_id;
  select b.name::text into v_branch from public.branch b where b.id = v_preparation.branch_id;
  perform private.audit('delivery_date_changed', p_preparation_id, format('HOITF %s, %s', v_number, v_branch), jsonb_build_object(
    'from', (v_preparation.delivered_at at time zone 'Asia/Manila')::date, 'to', p_date));
  return jsonb_build_object('hoitf_number', v_number, 'kept_later', v_later);
end;
$$;
revoke all on function public.sa_change_delivery_date(uuid, date) from public, anon;
grant execute on function public.sa_change_delivery_date(uuid, date) to authenticated;
