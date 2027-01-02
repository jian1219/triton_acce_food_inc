-- TAFI Admin can delete a branch stock request that is still waiting for review (Review Requests >
-- Delete). Requests already approved, rejected, prepared or delivered cannot be deleted here.
-- A copy of the deleted lines stays in the audit log.

create or replace function public.tafi_admin_delete_stock_requests(p_session_token uuid, p_request_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tafi_admin_id uuid := private.tafi_admin_id_for(p_session_token);
  v_found integer;
  v_pending integer;
  v_branches integer;
  v_branch text;
  v_lines jsonb;
begin
  if p_request_ids is null or cardinality(p_request_ids) = 0 then
    raise exception 'Choose a request to delete.';
  end if;

  perform request.id
  from public.branch_stock_requests as request
  where request.id = any(p_request_ids)
  order by request.id
  for update;

  select count(*)::integer,
         (count(*) filter (where request.status = 'pending'))::integer,
         count(distinct request.branch_id)::integer,
         min(branch.name),
         jsonb_agg(to_jsonb(request) || jsonb_build_object(
           'stock_no', stock.stock_no, 'item_description', stock.item_description) order by stock.stock_no)
  into v_found, v_pending, v_branches, v_branch, v_lines
  from public.branch_stock_requests as request
  left join public.branch as branch on branch.id = request.branch_id
  left join public.tafi_stock_inventory as stock on stock.id = request.stock_inventory_id
  where request.id = any(p_request_ids);

  if v_found <> (select count(distinct id) from unnest(p_request_ids) as id) then
    raise exception 'This request was already deleted or changed. Refresh and try again.';
  end if;
  if v_pending <> v_found then
    raise exception 'This request was already reviewed, so it cannot be deleted. Refresh and try again.';
  end if;
  if v_branches <> 1 then
    raise exception 'Delete the request of one branch at a time.';
  end if;

  delete from public.branch_stock_requests where id = any(p_request_ids);

  perform private.audit('stock_request_deleted', null, v_branch, jsonb_build_object(
    'tafi_admin_id', v_tafi_admin_id, 'line_count', v_found, 'lines', v_lines));
  return v_found;
end;
$$;

revoke all on function public.tafi_admin_delete_stock_requests(uuid, uuid[]) from public, anon, service_role;
grant execute on function public.tafi_admin_delete_stock_requests(uuid, uuid[]) to authenticated;
