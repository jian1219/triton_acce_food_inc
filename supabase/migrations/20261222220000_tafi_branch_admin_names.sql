-- Branch admin name per branch, for the signatory on printed forms (requisition, HOITF).
-- The newest Branch Admin of each branch is used.

create or replace function public.tafi_admin_list_branch_admin_names(p_session_token uuid)
returns table (branch_id uuid, branch_name text, admin_name text)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not exists (
    select 1
    from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;

  return query
  select distinct on (branch.id)
         branch.id,
         branch.name,
         branch_admin.name
  from public.branch as branch
  join public.branch_admin as branch_admin
    on branch_admin.branch_id = branch.id
  order by branch.id, branch_admin.created_at desc;
end;
$function$;

revoke all on function public.tafi_admin_list_branch_admin_names(uuid) from public, anon;
grant execute on function public.tafi_admin_list_branch_admin_names(uuid) to authenticated;
