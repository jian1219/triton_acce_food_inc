-- Back to review: the TAFI Admin cancels a preparation in progress (p_preparation_id), or takes back approved lines
-- that are not being prepared yet (p_request_ids), and the lines wait in Review Requests again with their current
-- quantities. Nothing was deducted from TAFI stock yet, so no stock changes. Prepared (scanned) lines are removed.
-- The HOITF number is given to the next preparation when it was the newest one.
-- Re-deliveries of missing items were never in the review: they go back to the approved orders.
create function public.tafi_admin_return_requests_to_review(
  p_session_token uuid, p_preparation_id uuid default null, p_request_ids uuid[] default null)
returns table(to_review integer, to_approved integer)
language plpgsql security definer set search_path to '' as $$
declare
  v_admin uuid := private.tafi_admin_id_for(p_session_token);
  v_preparation public.tafi_stock_request_preparations%rowtype;
  v_ids uuid[];
  v_found integer;
  v_branch text;
  v_year integer;
  v_sequence bigint;
  v_prepared jsonb;
  v_lines jsonb;
begin
  if (p_preparation_id is null) = (coalesce(cardinality(p_request_ids), 0) = 0) then
    raise exception 'Choose the request to send back to review.';
  end if;

  if p_preparation_id is not null then
    select * into v_preparation from public.tafi_stock_request_preparations where id = p_preparation_id for update;
    if not found then
      raise exception 'This preparation was already cancelled. Refresh and try again.';
    end if;
    if v_preparation.status <> 'preparing' then
      raise exception 'This request was already delivered, so it cannot go back to review.';
    end if;
    select array_agg(id) into v_ids from public.branch_stock_requests where preparation_id = p_preparation_id;
  else
    select array_agg(distinct id) into v_ids from unnest(p_request_ids) as id;
  end if;

  perform id from public.branch_stock_requests where id = any(v_ids) order by id for update;
  select count(*)::integer, min(b.name),
         jsonb_agg(jsonb_build_object('request_id', r.id, 'stock_no', s.stock_no, 'item_description', s.item_description,
           'quantity', r.quantity_requested, 'review_note', r.review_note, 'reviewed_at', r.reviewed_at) order by s.stock_no)
  into v_found, v_branch, v_lines
  from public.branch_stock_requests r
  join public.branch b on b.id = r.branch_id
  join public.tafi_stock_inventory s on s.id = r.stock_inventory_id
  where r.id = any(v_ids)
    and r.status = case when p_preparation_id is null then 'approved' else 'preparing' end;
  if v_found <> coalesce(cardinality(v_ids), 0) then
    raise exception 'This request was already changed. Refresh and try again.';
  end if;

  update public.branch_stock_requests r
  set status = case when r.redelivery_of_request_id is null then 'pending' else 'approved' end,
      preparation_id = null,
      reviewed_at = case when r.redelivery_of_request_id is null then null else coalesce(r.reviewed_at, now()) end,
      reviewed_by_tafi_admin_id = case when r.redelivery_of_request_id is null then null else r.reviewed_by_tafi_admin_id end,
      review_note = case when r.redelivery_of_request_id is null then null else r.review_note end
  where r.id = any(v_ids);
  select count(*) filter (where status = 'pending')::integer, count(*) filter (where status = 'approved')::integer
  into to_review, to_approved
  from public.branch_stock_requests where id = any(v_ids);

  if p_preparation_id is not null then
    select jsonb_agg(jsonb_build_object('barcode', barcode, 'stock_no', stock_no, 'quantity', quantity)) into v_prepared
    from public.tafi_stock_request_preparation_items where preparation_id = p_preparation_id;
    select hoitf_year, hoitf_sequence into v_year, v_sequence from public.tafi_admin_hoitf_numbers where preparation_id = p_preparation_id;
    delete from public.tafi_stock_request_preparation_items where preparation_id = p_preparation_id;
    delete from public.tafi_stock_request_preparations where id = p_preparation_id; -- its HOITF number goes with it
    update public.tafi_admin_hoitf_number_sequence
    set next_sequence = v_sequence
    where singleton and next_year = v_year and next_sequence = v_sequence + 1;
  end if;

  perform private.audit('stock_request_returned_to_review', p_preparation_id, v_branch, jsonb_build_object(
    'tafi_admin_id', v_admin, 'line_count', v_found, 'lines', v_lines, 'prepared_lines', v_prepared,
    'hoitf_number', v_year || '-' || v_sequence));
  return next;
end;
$$;
revoke all on function public.tafi_admin_return_requests_to_review(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.tafi_admin_return_requests_to_review(uuid, uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';
