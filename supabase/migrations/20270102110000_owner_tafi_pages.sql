-- The Owner dashboard has every TAFI Admin page, like the Super Admin's TAFI menu
-- (20261228210000_super_admin_tafi_pages). The Owner gets a TAFI session of their own: only their
-- sign-in can use it (private.session_visible), and what they save is recorded as "<name> (Owner)".

-- Opens (or reuses) the TAFI session of a user whose role the caller has already checked.
create or replace function private.open_tafi_session_as(p_user public.app_user, p_label text, p_user_agent text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agent text := left(p_user_agent, 300);
  v_profile uuid;
  v_token uuid;
  v_expires timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('sa_tafi_' || p_user.auth_user_id::text, 0));
  select p.tafi_admin_id into v_profile from private.super_admin_tafi_profile p where p.auth_user_id = p_user.auth_user_id;
  if v_profile is null then
    insert into public.tafi_admin (name, email, password_hash)
    values (p_user.full_name || ' (' || p_label || ')',
      replace(lower(p_label), ' ', '-') || '-' || p_user.auth_user_id || '@profile.invalid',
      extensions.crypt(gen_random_uuid()::text || gen_random_uuid()::text, extensions.gen_salt('bf')))
    returning id into v_profile;
    insert into private.super_admin_tafi_profile (auth_user_id, tafi_admin_id) values (p_user.auth_user_id, v_profile);
  end if;

  -- A refresh of the page on the same device keeps the session it has.
  select s.session_token, s.expires_at into v_token, v_expires
  from private.tafi_admin_session_store s
  where s.auth_user_id = p_user.auth_user_id and s.tafi_admin_id = v_profile and s.revoked_at is null
    and s.user_agent is not distinct from v_agent and s.expires_at > now() + interval '2 hours'
  order by s.expires_at desc
  limit 1;
  if v_token is null then
    v_token := gen_random_uuid();
    v_expires := now() + interval '12 hours';
    insert into private.tafi_admin_session_store (session_token, tafi_admin_id, expires_at, auth_user_id, user_agent)
    values (v_token, v_profile, v_expires, p_user.auth_user_id, v_agent);
  end if;
  return jsonb_build_object('session_token', v_token, 'expires_at', v_expires);
end;
$$;
revoke all on function private.open_tafi_session_as(public.app_user, text, text) from public, anon, authenticated;

create or replace function public.sa_open_tafi_session(p_user_agent text default null)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.open_tafi_session_as(private.require_super_admin(), 'Super Admin', p_user_agent);
$$;

create or replace function public.owner_open_tafi_session(p_user_agent text default null)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.open_tafi_session_as(private.current_app_user(array['owner']::public.app_role[]), 'Owner', p_user_agent);
$$;
revoke all on function public.owner_open_tafi_session(text) from public, anon, service_role;
grant execute on function public.owner_open_tafi_session(text) to authenticated;

-- Files (the HR cabinets) check the signed-in role, not the TAFI session: the Owner may use them too.
do $m$
declare
  v_sig text;
  v_def text;
  v_old constant text := '''super_admin''';
begin
  foreach v_sig in array array[
    'private.hr_user()', 'private.hr_can_edit(public.app_user, public.hr_file)',
    'public.hr_delete_file(uuid)', 'public.hr_may_upload(text)', 'public.hr_may_open(text, text)'
  ] loop
    v_def := replace(pg_get_functiondef(v_sig::regprocedure), chr(13), '');
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'Expected one match in %', v_sig;
    end if;
    execute replace(v_def, v_old, v_old || ', ''owner''');
  end loop;
end;
$m$;
