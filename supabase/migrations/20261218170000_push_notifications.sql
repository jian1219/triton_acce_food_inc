-- Phone notifications (web push) for requests waiting on someone.
--
-- A phone that turns notifications on saves a push subscription here. When a leave or cash
-- advance request reaches a step, a trigger posts the notification to the site's send-push
-- function (Netlify), which delivers it. The function URL and shared secret live in Vault
-- (names 'push_function_url' and 'push_secret'); until both are set nothing is sent, and a
-- failed send never blocks the request itself.

create extension if not exists pg_net with schema extensions;

create table if not exists public.push_subscription (
  endpoint text primary key,
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth_key text not null,
  app_path text not null default '/',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscription_user_idx on public.push_subscription (auth_user_id);

alter table public.push_subscription enable row level security;
revoke all on public.push_subscription from public, anon, authenticated;

-- Save (or move to the signed-in user) this phone's subscription.
create or replace function public.app_save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_app_path text default '/'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text := coalesce(nullif(trim(p_app_path), ''), '/');
begin
  if auth.uid() is null or not exists (
    select 1 from public.app_user where auth_user_id = auth.uid() and is_active
  ) then
    raise exception 'Sign in to turn on notifications' using errcode = '42501';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then
    raise exception 'This notification address is not valid';
  end if;
  if coalesce(length(p_p256dh), 0) not between 20 and 200 or coalesce(length(p_auth), 0) not between 8 and 100 then
    raise exception 'This notification key is not valid';
  end if;
  if v_path !~ '^/[A-Za-z0-9/_-]*$' or length(v_path) > 100 then
    v_path := '/';
  end if;

  insert into public.push_subscription (endpoint, auth_user_id, p256dh, auth_key, app_path)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, v_path)
  on conflict (endpoint) do update
    set auth_user_id = excluded.auth_user_id,
        p256dh = excluded.p256dh,
        auth_key = excluded.auth_key,
        app_path = excluded.app_path,
        updated_at = now();
end;
$$;

create or replace function public.app_delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscription
  where endpoint = p_endpoint and auth_user_id = auth.uid();
$$;

-- Sends one notification to every phone of the given users. Never raises.
create or replace function private.push_send(
  p_auth_user_ids uuid[],
  p_title text,
  p_body text,
  p_tag text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_subscriptions jsonb;
begin
  if p_auth_user_ids is null or cardinality(p_auth_user_ids) = 0 then
    return;
  end if;

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_function_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_secret';
  if v_url is null or v_secret is null then
    return;
  end if;

  select jsonb_agg(jsonb_build_object(
           'endpoint', subscription.endpoint,
           'keys', jsonb_build_object('p256dh', subscription.p256dh, 'auth', subscription.auth_key),
           'url', subscription.app_path
         ))
  into v_subscriptions
  from public.push_subscription as subscription
  where subscription.auth_user_id = any (p_auth_user_ids);

  if v_subscriptions is null then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('subscriptions', v_subscriptions, 'title', p_title, 'body', p_body, 'tag', p_tag),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 8000
  );
exception when others then
  raise warning 'Push notification was not sent: %', sqlerrm;
end;
$$;

-- Who acts next. p_applicant is the employee who asked, so a Store Manager never gets their own
-- request (the Owner approves it instead).
create or replace function private.push_users(p_role public.app_role, p_branch_id uuid, p_applicant uuid default null)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(auth_user_id), '{}')
  from public.app_user
  where is_active
    and auth_user_id is not null
    and role = p_role
    and (p_role not in ('branch_admin', 'store_manager') or branch_id = p_branch_id)
    and (p_role <> 'store_manager' or p_applicant is null or employee_id is distinct from p_applicant)
$$;

create or replace function private.push_applicant_users(p_employee_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(auth_user_id), '{}')
  from public.app_user
  where is_active and auth_user_id is not null and p_employee_id is not null and employee_id = p_employee_id
$$;

create or replace function private.push_is_store_manager(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_employee_id is not null and exists (
    select 1 from public.app_user where role = 'store_manager' and is_active and employee_id = p_employee_id
  )
$$;

create or replace function private.push_on_leave_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee uuid;
  v_name text;
  v_body text;
  v_manager boolean;
begin
  if tg_op = 'UPDATE'
    and old.status is not distinct from new.status
    and old.approval_stage is not distinct from new.approval_stage then
    return null;
  end if;
  if new.approval_stage is null or new.approval_stage = 'legacy' then
    return null;
  end if;

  v_employee := private.wf_leave_employee_id(new.branch_id, new.employee_code);
  select name into v_name from public.employee where id = v_employee;
  v_body := concat_ws(' · ',
    coalesce(v_name, new.employee_code),
    initcap(replace(coalesce(new.leave_type, 'leave'), '_', ' ')),
    case when new.end_date is distinct from new.start_date
      then to_char(new.start_date, 'Mon FMDD') || ' – ' || to_char(new.end_date, 'Mon FMDD')
      else to_char(new.start_date, 'Mon FMDD, YYYY') end);
  v_manager := private.push_is_store_manager(v_employee);

  if new.status = 'pending' then
    if new.approval_stage = 'filed' then
      perform private.push_send(private.push_users('branch_admin', new.branch_id), 'Leave request to prepare', v_body, 'leave-' || new.id);
    elsif new.approval_stage = 'prepared' then
      perform private.push_send(private.push_users('tafi_admin', new.branch_id), 'Leave request to certify', v_body, 'leave-' || new.id);
    elsif new.approval_stage = 'certified' then
      if v_manager then
        perform private.push_send(private.push_users('owner', new.branch_id), 'Store Manager leave to approve', v_body, 'leave-' || new.id);
      else
        perform private.push_send(private.push_users('store_manager', new.branch_id, v_employee), 'Leave request to approve', v_body, 'leave-' || new.id);
      end if;
    elsif new.approval_stage = 'manager_approved' then
      perform private.push_send(private.push_users('owner', new.branch_id), 'Leave request to accept', v_body, 'leave-' || new.id);
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'pending' then
    perform private.push_send(
      private.push_applicant_users(v_employee),
      case when new.status = 'approved' then 'Your leave was approved' else 'Your leave was not approved' end,
      v_body,
      'leave-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'Leave notification skipped: %', sqlerrm;
  return null;
end;
$$;

create or replace function private.push_on_cash_advance_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_body text;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return null;
  end if;

  select name into v_name from public.employee where id = new.employee_id;
  v_body := concat_ws(' · ', coalesce(v_name, new.payee), '₱' || to_char(new.amount, 'FM999,999,990.00'), new.ca_no);

  if new.status = 'pending' then
    perform private.push_send(private.push_users('branch_admin', new.branch_id), 'Cash advance to prepare', v_body, 'cash-' || new.id);
  elsif new.status = 'prepared' then
    if private.push_is_store_manager(new.employee_id) then
      perform private.push_send(private.push_users('owner', new.branch_id), 'Store Manager cash advance to approve', v_body, 'cash-' || new.id);
    else
      perform private.push_send(private.push_users('store_manager', new.branch_id, new.employee_id), 'Cash advance to approve', v_body, 'cash-' || new.id);
    end if;
  elsif tg_op = 'UPDATE' and new.status in ('approved', 'rejected') then
    perform private.push_send(
      private.push_applicant_users(new.employee_id),
      case when new.status = 'approved' then 'Your cash advance was approved' else 'Your cash advance was not approved' end,
      v_body,
      'cash-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'Cash advance notification skipped: %', sqlerrm;
  return null;
end;
$$;

drop trigger if exists push_leave_request on public.branch_employee_leave_request;
create trigger push_leave_request
  after insert or update of status, approval_stage on public.branch_employee_leave_request
  for each row execute function private.push_on_leave_request();

drop trigger if exists push_cash_advance_request on public.employee_app_cash_advance_request;
create trigger push_cash_advance_request
  after insert or update of status on public.employee_app_cash_advance_request
  for each row execute function private.push_on_cash_advance_request();

-- "Send a test" button: a notification to the signed-in user's own phones.
create or replace function public.app_send_test_push()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select count(*) into v_count from public.push_subscription where auth_user_id = auth.uid();
  if v_count = 0 then
    raise exception 'Notifications are not turned on for this account';
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'push_function_url')
    or not exists (select 1 from vault.decrypted_secrets where name = 'push_secret') then
    raise exception 'Phone notifications are not set up on the server yet';
  end if;
  perform private.push_send(array[auth.uid()], 'Notifications are on', 'You will be notified here when a request needs you.', 'test');
  return v_count;
end;
$$;

-- The send-push function reports phones that no longer accept notifications.
create or replace function public.push_forget_subscriptions(p_secret text, p_endpoints text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
  v_count integer;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_secret';
  if v_secret is null or p_secret is distinct from v_secret then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  delete from public.push_subscription where endpoint = any (coalesce(p_endpoints, '{}'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.app_save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.app_delete_push_subscription(text) from public, anon;
revoke all on function public.app_send_test_push() from public, anon;
revoke all on function public.push_forget_subscriptions(text, text[]) from public;
grant execute on function public.app_save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.app_delete_push_subscription(text) to authenticated;
grant execute on function public.app_send_test_push() to authenticated;
grant execute on function public.push_forget_subscriptions(text, text[]) to anon, authenticated;

revoke all on function private.push_send(uuid[], text, text, text) from public, anon, authenticated;
revoke all on function private.push_users(public.app_role, uuid, uuid) from public, anon, authenticated;
revoke all on function private.push_applicant_users(uuid) from public, anon, authenticated;
revoke all on function private.push_is_store_manager(uuid) from public, anon, authenticated;
revoke all on function private.push_on_leave_request() from public, anon, authenticated;
revoke all on function private.push_on_cash_advance_request() from public, anon, authenticated;
