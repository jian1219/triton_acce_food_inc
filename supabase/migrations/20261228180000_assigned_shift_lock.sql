-- Assigned shifts are locked for Branch Admins. To change one, the Branch Admin asks the Super Admin
-- to unlock; the Super Admin unlocks the branch for some hours (it locks again by itself), or says
-- no. Every change of an assigned shift is now in the audit log.
-- The Super Admin's own shift schedule changes (sa_save_branch_shift and others) are not affected.

-- No row, or unlocked_until in the past = locked.
create table public.branch_shift_lock (
  branch_id uuid primary key references public.branch (id) on delete cascade,
  unlocked_until timestamptz,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.branch_shift_lock enable row level security;
revoke all on public.branch_shift_lock from public, anon, authenticated;

create table public.branch_shift_unlock_request (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch (id) on delete cascade,
  requested_by uuid,
  requested_name text not null,
  reason text not null check (length(reason) between 1 and 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz
);
create unique index branch_shift_unlock_request_one_pending on public.branch_shift_unlock_request (branch_id) where status = 'pending';
create index branch_shift_unlock_request_branch_idx on public.branch_shift_unlock_request (branch_id, created_at desc);
alter table public.branch_shift_unlock_request enable row level security;
revoke all on public.branch_shift_unlock_request from public, anon, authenticated;

-- Open screens refresh by themselves.
create trigger branch_shift_lock_live_update after insert or update or delete on public.branch_shift_lock
for each statement execute function private.broadcast_table_change();
create trigger branch_shift_unlock_request_live_update after insert or update or delete on public.branch_shift_unlock_request
for each statement execute function private.broadcast_table_change();

create function private.shift_unlocked_until(p_branch_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select l.unlocked_until from public.branch_shift_lock l where l.branch_id = p_branch_id and l.unlocked_until > now();
$$;

create function private.shift_lock_branch(p_session_token uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid;
begin
  select ba.branch_id into v_branch_id
  from public.branch_admin_session s
  join public.branch_admin ba on ba.id = s.branch_admin_id
  where s.session_token = p_session_token and s.expires_at > now();
  if v_branch_id is null then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
  return v_branch_id;
end;
$$;

-- Branch Admin: is it unlocked, and what happened to the last request.
create function public.branch_admin_get_shift_lock(p_session_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.shift_lock_branch(p_session_token);
begin
  return jsonb_build_object(
    'unlocked_until', private.shift_unlocked_until(v_branch_id),
    'request', (
      select jsonb_build_object('status', r.status, 'reason', r.reason, 'created_at', r.created_at, 'decided_at', r.decided_at)
      from public.branch_shift_unlock_request r where r.branch_id = v_branch_id order by r.created_at desc limit 1));
end;
$$;

create function public.branch_admin_request_shift_unlock(p_session_token uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.shift_lock_branch(p_session_token);
  v_reason text := left(nullif(btrim(p_reason), ''), 300);
  v_name text;
begin
  if v_reason is null then
    raise exception 'Write why the shifts need to change' using errcode = '22023';
  end if;
  if private.shift_unlocked_until(v_branch_id) is not null then
    raise exception 'Assigned shifts are already unlocked' using errcode = '22023';
  end if;
  select u.full_name into v_name from public.app_user u where u.auth_user_id = auth.uid();
  insert into public.branch_shift_unlock_request (branch_id, requested_by, requested_name, reason)
  values (v_branch_id, auth.uid(), coalesce(v_name, 'Branch Admin'), v_reason)
  on conflict (branch_id) where status = 'pending' do nothing;
  if not found then
    raise exception 'A request is already waiting for the Super Admin' using errcode = '23505';
  end if;
end;
$$;

-- The lock itself, and an audit entry for every change.
do $mig$
declare
  v_def text := pg_get_functiondef('public.branch_admin_set_employee_shift(uuid, text, text)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_def, '  if v_shift is not null and not exists (',
    '  if private.shift_unlocked_until(v_branch_id) is null then
    raise exception ''Assigned shifts are locked. Ask the Super Admin to unlock them.'' using errcode = ''42501'';
  end if;
  select e.id, e.name, e.assigned_shift into v_employee_id, v_employee_name, v_old_shift
  from public.employee e
  where e.branch_id = v_branch_id and e.employee_code = trim(p_employee_code) and e.employment_status = ''active''
  for update;

  if v_shift is not null and not exists (');
  v_new := replace(v_new, '  v_branch_id uuid;', '  v_branch_id uuid;
  v_employee_id uuid;
  v_employee_name text;
  v_old_shift text;');
  v_new := replace(v_new, '  return v_shift;', '  if v_old_shift is distinct from v_shift then
    perform private.audit(''assigned_shift_changed'', v_employee_id, v_employee_name,
      jsonb_build_object(''from'', coalesce(v_old_shift, ''Not set''), ''to'', coalesce(v_shift, ''Not set'')));
  end if;
  return v_shift;');
  if v_new !~ 'shift_unlocked_until' or v_new !~ 'v_old_shift text' or v_new !~ 'assigned_shift_changed' then
    raise exception 'branch_admin_set_employee_shift is not as expected';
  end if;
  execute v_new;
end;
$mig$;

-- ---- Super Admin ---------------------------------------------------------------------------------
create function public.sa_list_shift_locks()
returns table (branch_id uuid, branch_name text, unlocked_until timestamptz,
  request_id uuid, requested_name text, reason text, requested_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select b.id, b.name::text, private.shift_unlocked_until(b.id), r.id, r.requested_name, r.reason, r.created_at
  from public.branch b
  left join public.branch_shift_unlock_request r on r.branch_id = b.id and r.status = 'pending'
  order by r.created_at nulls last, b.name;
end;
$$;

-- p_hours 0 = lock now; 1 to 72 = unlock for that long (this also approves a waiting request).
create function public.sa_set_shift_lock(p_branch_id uuid, p_hours integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch text;
  v_until timestamptz;
  v_user uuid;
begin
  perform private.require_super_admin();
  select b.name::text into v_branch from public.branch b where b.id = p_branch_id;
  if v_branch is null then
    raise exception 'Branch not found' using errcode = '22023';
  end if;
  if p_hours is null or p_hours not between 0 and 72 then
    raise exception 'Unlock for 1 to 72 hours' using errcode = '22023';
  end if;
  v_until := case when p_hours > 0 then now() + make_interval(hours => p_hours) end;

  insert into public.branch_shift_lock (branch_id, unlocked_until, updated_by, updated_at)
  values (p_branch_id, v_until, auth.uid(), now())
  on conflict (branch_id) do update
  set unlocked_until = excluded.unlocked_until, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  if p_hours > 0 then
    update public.branch_shift_unlock_request r
    set status = 'approved', decided_by = auth.uid(), decided_at = now()
    where r.branch_id = p_branch_id and r.status = 'pending'
    returning r.requested_by into v_user;
    perform private.shift_unlock_push(v_user, 'Assigned shifts unlocked',
      format('You can change shifts until %s.', to_char(v_until at time zone 'Asia/Manila', 'Mon FMDD, FMHH12:MI AM')));
  end if;
  perform private.audit(case when p_hours > 0 then 'assigned_shifts_unlocked' else 'assigned_shifts_locked' end,
    p_branch_id, v_branch, jsonb_build_object('hours', p_hours));
end;
$$;

create function public.sa_deny_shift_unlock(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.branch_shift_unlock_request;
begin
  perform private.require_super_admin();
  update public.branch_shift_unlock_request r
  set status = 'denied', decided_by = auth.uid(), decided_at = now()
  where r.id = p_request_id and r.status = 'pending'
  returning r.* into v_request;
  if v_request.id is null then
    raise exception 'This request was already answered' using errcode = '22023';
  end if;
  perform private.shift_unlock_push(v_request.requested_by, 'Shift unlock not approved', 'The Super Admin did not unlock the assigned shifts.');
  perform private.audit('assigned_shifts_unlock_denied', v_request.branch_id,
    (select b.name::text from public.branch b where b.id = v_request.branch_id), jsonb_build_object('reason', v_request.reason));
end;
$$;

-- A phone notification must never stop the decision itself.
create function private.shift_unlock_push(p_user uuid, p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is not null then
    perform private.push_send(array[p_user], p_title, p_body, 'shift-unlock');
  end if;
exception when others then
  raise warning 'Shift unlock notification was not sent: %', sqlerrm;
end;
$$;

revoke all on function private.shift_unlocked_until(uuid) from public, anon, authenticated;
revoke all on function private.shift_lock_branch(uuid) from public, anon, authenticated;
revoke all on function private.shift_unlock_push(uuid, text, text) from public, anon, authenticated;
revoke all on function public.branch_admin_get_shift_lock(uuid) from public, anon;
revoke all on function public.branch_admin_request_shift_unlock(uuid, text) from public, anon;
revoke all on function public.sa_list_shift_locks() from public, anon;
revoke all on function public.sa_set_shift_lock(uuid, integer) from public, anon;
revoke all on function public.sa_deny_shift_unlock(uuid) from public, anon;
grant execute on function public.branch_admin_get_shift_lock(uuid) to authenticated;
grant execute on function public.branch_admin_request_shift_unlock(uuid, text) to authenticated;
grant execute on function public.sa_list_shift_locks() to authenticated;
grant execute on function public.sa_set_shift_lock(uuid, integer) to authenticated;
grant execute on function public.sa_deny_shift_unlock(uuid) to authenticated;
