-- Unlock the attendance tablet's Manager area with a QR code. The tablet shows a QR (valid 2
-- minutes); a TAFI Admin (or Super Admin, or this branch's Branch Admin / Store Manager, the same
-- people who may unlock with a password) scans it with the TAFI Admin phone app, and the tablet,
-- which checks every 2 seconds, unlocks for the usual 10 minutes under that person's name.
-- The QR carries only a random code; the database keeps its hash.

create table if not exists private.attendance_tablet_qr_unlock (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch (id) on delete cascade,
  code_hash bytea not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unlock_token uuid,
  approved_at timestamptz,
  collected_at timestamptz
);
revoke all on private.attendance_tablet_qr_unlock from public, anon, authenticated;

-- Tablet: a new QR code (older ones of this tablet's branch stop working).
create or replace function public.attendance_tablet_qr_unlock_start(p_session_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_code text := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
  v_expires timestamptz := now() + interval '2 minutes';
begin
  delete from private.attendance_tablet_qr_unlock
  where branch_id = v_branch_id or expires_at < now() - interval '1 hour';
  insert into private.attendance_tablet_qr_unlock (branch_id, code_hash, expires_at)
  values (v_branch_id, extensions.digest(v_code, 'sha256'), v_expires);
  return jsonb_build_object('code', v_code, 'expires_at', v_expires);
end;
$$;

-- Tablet: has the QR been scanned? Returns the unlock once (like attendance_tablet_unlock).
create or replace function public.attendance_tablet_qr_unlock_poll(p_session_token uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_row private.attendance_tablet_qr_unlock;
  v_unlock private.attendance_tablet_unlock;
begin
  select * into v_row from private.attendance_tablet_qr_unlock
  where code_hash = extensions.digest(coalesce(p_code, ''), 'sha256') and branch_id = v_branch_id
  for update;
  if not found then return jsonb_build_object('status', 'expired'); end if;
  if v_row.unlock_token is null then
    return jsonb_build_object('status', case when v_row.expires_at <= now() then 'expired' else 'waiting' end);
  end if;
  if v_row.collected_at is not null then return jsonb_build_object('status', 'expired'); end if;

  select * into v_unlock from private.attendance_tablet_unlock
  where token = v_row.unlock_token and revoked_at is null and expires_at > now();
  if not found then return jsonb_build_object('status', 'expired'); end if;
  update private.attendance_tablet_qr_unlock set collected_at = now() where id = v_row.id;
  return jsonb_build_object('status', 'approved', 'ok', true, 'token', v_unlock.token, 'name', v_unlock.approver_name,
    'role', v_unlock.approver_role, 'expires_at', v_unlock.expires_at);
end;
$$;

-- Phone (signed in): approve the QR shown on a tablet. Returns the branch name.
create or replace function public.tablet_qr_unlock_approve(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user := private.current_app_user(
    array['tafi_admin', 'super_admin', 'branch_admin', 'store_manager']::public.app_role[]);
  v_row private.attendance_tablet_qr_unlock;
  v_branch text;
  v_token uuid;
begin
  select * into v_row from private.attendance_tablet_qr_unlock
  where code_hash = extensions.digest(coalesce(p_code, ''), 'sha256')
  for update;
  if not found or v_row.expires_at <= now() then
    raise exception 'This tablet QR code has expired. Tap Manager on the tablet again for a new one.' using errcode = '22023';
  end if;
  if v_row.unlock_token is not null then
    raise exception 'This tablet QR code was already used.' using errcode = '22023';
  end if;
  if v_user.role in ('branch_admin', 'store_manager') and v_user.branch_id is distinct from v_row.branch_id then
    raise exception 'You can only unlock the tablet of your own branch.' using errcode = '42501';
  end if;

  -- One live unlock per branch at a time, 10 minutes, like the password unlock.
  update private.attendance_tablet_unlock set revoked_at = now()
  where branch_id = v_row.branch_id and revoked_at is null and expires_at > now();
  insert into private.attendance_tablet_unlock (branch_id, approver_auth_id, approver_name, approver_role, approver_profile_id, expires_at)
  values (v_row.branch_id, v_user.auth_user_id, v_user.full_name, v_user.role, v_user.profile_id, now() + interval '10 minutes')
  returning token into v_token;
  update private.attendance_tablet_qr_unlock set unlock_token = v_token, approved_at = now() where id = v_row.id;

  select b.name::text into v_branch from public.branch b where b.id = v_row.branch_id;
  perform private.audit('tablet_unlocked_by_qr', v_row.branch_id, v_branch, jsonb_build_object('by', v_user.email));
  return v_branch;
end;
$$;

revoke all on function public.attendance_tablet_qr_unlock_start(uuid) from public, anon;
revoke all on function public.attendance_tablet_qr_unlock_poll(uuid, text) from public, anon;
revoke all on function public.tablet_qr_unlock_approve(text) from public, anon;
grant execute on function public.attendance_tablet_qr_unlock_start(uuid) to authenticated;
grant execute on function public.attendance_tablet_qr_unlock_poll(uuid, text) to authenticated;
grant execute on function public.tablet_qr_unlock_approve(text) to authenticated;

-- The tablet's attendance-scope session may call the two tablet functions.
insert into private.device_scope_rpc (scope, rpc_name)
select 'attendance', fn from unnest(array['attendance_tablet_qr_unlock_start', 'attendance_tablet_qr_unlock_poll']) as fn
where not exists (select 1 from private.device_scope_rpc d where d.scope = 'attendance' and d.rpc_name = fn);
