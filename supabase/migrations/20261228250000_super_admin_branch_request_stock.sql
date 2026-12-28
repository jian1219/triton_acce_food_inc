-- Super Admin > right menu > Branch Admin > Request Stock: the branch's own page, for any branch.
--
-- The page works with a Branch Admin session. sa_open_branch_stock_session gives the Super Admin one
-- for the chosen branch that can call only the functions of this page (private.device_scope_rpc) and
-- only with the Super Admin's own sign-in. Like store managers and tablets, it acts on behalf of the
-- branch's first Branch Admin, so the records keep that id; what the Super Admin really did is in
-- the audit log under their own name.
insert into private.device_scope_rpc (scope, rpc_name) values
  ('super_admin_stock', 'branch_admin_list_tafi_stock_items'),
  ('super_admin_stock', 'branch_admin_list_stock_requests'),
  ('super_admin_stock', 'branch_admin_list_stock_deliveries'),
  ('super_admin_stock', 'branch_admin_create_stock_request_batch'),
  ('super_admin_stock', 'branch_admin_confirm_stock_delivery')
on conflict do nothing;

create function public.sa_open_branch_stock_session(p_branch_id uuid, p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.require_super_admin();
  v_agent text := left(p_user_agent, 300);
  v_branch public.branch;
  v_admin uuid;
  v_token uuid;
  v_expires timestamptz;
begin
  select * into v_branch from public.branch b where b.id = p_branch_id;
  if not found then
    raise exception 'Choose a branch' using errcode = '22023';
  end if;
  select ba.id into v_admin from public.branch_admin ba where ba.branch_id = p_branch_id order by ba.created_at limit 1;
  if v_admin is null then
    raise exception 'This branch has no Branch Admin yet. Create one first.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sa_branch_' || v_user.auth_user_id::text || p_branch_id::text, 0));
  select s.session_token, s.expires_at into v_token, v_expires
  from private.branch_admin_session_store s
  where s.auth_user_id = v_user.auth_user_id and s.branch_admin_id = v_admin and s.scope = 'super_admin_stock'
    and s.revoked_at is null and s.user_agent is not distinct from v_agent and s.expires_at > now() + interval '2 hours'
  order by s.expires_at desc
  limit 1;
  if v_token is null then
    v_token := gen_random_uuid();
    v_expires := now() + interval '12 hours';
    insert into private.branch_admin_session_store (session_token, branch_admin_id, expires_at, auth_user_id, scope, user_agent)
    values (v_token, v_admin, v_expires, v_user.auth_user_id, 'super_admin_stock', v_agent);
  end if;
  return jsonb_build_object(
    'session_token', v_token, 'expires_at', v_expires, 'branch_id', p_branch_id, 'branch_name', v_branch.name,
    -- For the printed forms: the name the other forms use.
    'admin_name', (select ba.name from public.branch_admin ba where ba.branch_id = p_branch_id order by ba.created_at desc limit 1));
end;
$$;
revoke all on function public.sa_open_branch_stock_session(uuid, text) from public, anon;
grant execute on function public.sa_open_branch_stock_session(uuid, text) to authenticated;

-- Writes an audit entry only when the person signed in is the Super Admin.
create function private.audit_super_admin_for_branch(p_action text, p_branch_id uuid, p_details jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.app_user u where u.auth_user_id = auth.uid() and u.role = 'super_admin' and u.is_active) then
    perform private.audit(p_action, p_branch_id, (select b.name::text from public.branch b where b.id = p_branch_id), p_details);
  end if;
end;
$$;
revoke all on function private.audit_super_admin_for_branch(text, uuid, jsonb) from public, anon, authenticated;

do $mig$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.branch_admin_create_stock_request_batch(uuid, jsonb)'::regprocedure);
  v_new := replace(v_def, '  return v_request_group_id;', '  perform private.audit_super_admin_for_branch(''branch_stock_requested'', v_branch_id,
    jsonb_build_object(''items'', jsonb_array_length(p_items), ''request_group_id'', v_request_group_id));
  return v_request_group_id;');
  if v_new = v_def then raise exception 'branch_admin_create_stock_request_batch is not as expected'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.branch_admin_confirm_stock_delivery(uuid, uuid, jsonb)'::regprocedure);
  v_new := replace(v_def, '  return query
  select v_received, v_missing,', '  perform private.audit_super_admin_for_branch(''branch_delivery_confirmed'', v_branch_id, jsonb_build_object(
    ''hoitf'', (select format(''%s-%s'', n.hoitf_year, n.hoitf_sequence) from public.tafi_admin_hoitf_numbers n where n.preparation_id = p_preparation_id),
    ''items'', v_received, ''short'', v_missing));
  return query
  select v_received, v_missing,');
  if v_new = v_def then raise exception 'branch_admin_confirm_stock_delivery is not as expected'; end if;
  execute v_new;
end;
$mig$;
