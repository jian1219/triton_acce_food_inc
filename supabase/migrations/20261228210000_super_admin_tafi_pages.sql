-- Super Admin > TAFI menu: the Super Admin can use every TAFI Admin page inside the Control Center.
--
-- Those pages work with a TAFI Admin session token. sa_open_tafi_session gives the Super Admin one
-- of their own. It belongs to the Super Admin's sign-in (private.session_visible), so nobody else
-- can use it, and what they save is recorded under their own name, "<name> (Super Admin)".
-- That profile has no sign-in of its own.
create table private.super_admin_tafi_profile (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  tafi_admin_id uuid not null references public.tafi_admin (id)
);

create function public.sa_open_tafi_session(p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.require_super_admin();
  v_agent text := left(p_user_agent, 300);
  v_profile uuid;
  v_token uuid;
  v_expires timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('sa_tafi_' || v_user.auth_user_id::text, 0));
  select p.tafi_admin_id into v_profile from private.super_admin_tafi_profile p where p.auth_user_id = v_user.auth_user_id;
  if v_profile is null then
    insert into public.tafi_admin (name, email, password_hash)
    values (v_user.full_name || ' (Super Admin)', 'super-admin-' || v_user.auth_user_id || '@profile.invalid',
      extensions.crypt(gen_random_uuid()::text || gen_random_uuid()::text, extensions.gen_salt('bf')))
    returning id into v_profile;
    insert into private.super_admin_tafi_profile (auth_user_id, tafi_admin_id) values (v_user.auth_user_id, v_profile);
  end if;

  -- A refresh of the page on the same device keeps the session it has.
  select s.session_token, s.expires_at into v_token, v_expires
  from private.tafi_admin_session_store s
  where s.auth_user_id = v_user.auth_user_id and s.tafi_admin_id = v_profile and s.revoked_at is null
    and s.user_agent is not distinct from v_agent and s.expires_at > now() + interval '2 hours'
  order by s.expires_at desc
  limit 1;
  if v_token is null then
    v_token := gen_random_uuid();
    v_expires := now() + interval '12 hours';
    insert into private.tafi_admin_session_store (session_token, tafi_admin_id, expires_at, auth_user_id, user_agent)
    values (v_token, v_profile, v_expires, v_user.auth_user_id, v_agent);
  end if;
  return jsonb_build_object('session_token', v_token, 'expires_at', v_expires);
end;
$$;
revoke all on function public.sa_open_tafi_session(text) from public, anon;
grant execute on function public.sa_open_tafi_session(text) to authenticated;

-- Requests & Forms and Branch Status: the Super Admin sees every branch, like the TAFI Admin and
-- Owner. Read only: the approval functions still check each step's own role.
create or replace function private.wf_scope_branch(p_user public.app_user, p_branch_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user.role in ('branch_admin', 'store_manager') then
    return p_user.branch_id;
  elsif p_user.role in ('tafi_admin', 'owner', 'super_admin') then
    return p_branch_id;
  end if;
  raise exception 'Your account cannot see these requests' using errcode = '42501';
end;
$$;
