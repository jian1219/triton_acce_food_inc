-- Live updates: when requests, announcements, the daily inventory log or attendance change, the
-- database sends a small "this table changed" signal on the private Realtime channel 'app-changes'.
-- Open screens listening for that table reload their own data through the usual functions, so the
-- signal carries no data (only the table name) and nobody sees more than before.
-- Only signed-in, active accounts can join the channel.

create or replace function public.realtime_can_receive_app_changes()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and exists (select 1 from public.app_user where auth_user_id = auth.uid() and is_active)
$$;

revoke all on function public.realtime_can_receive_app_changes() from public, anon;
grant execute on function public.realtime_can_receive_app_changes() to authenticated;

drop policy if exists app_changes_receive on realtime.messages;
create policy app_changes_receive on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'app-changes'
    and (select public.realtime_can_receive_app_changes())
  );

-- One signal per statement (not per row), and never blocks the change itself.
create or replace function private.broadcast_table_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(jsonb_build_object('table', tg_table_name), 'change', 'app-changes', true);
  return null;
exception when others then
  raise warning 'Live update was not sent: %', sqlerrm;
  return null;
end;
$$;

revoke all on function private.broadcast_table_change() from public, anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'employee_app_cash_advance_request',
    'branch_employee_leave_request',
    'tafi_connect_announcement',
    'branch_inventory_daily_log',
    'employee_attendance'
  ] loop
    execute format('drop trigger if exists %I on public.%I', v_table || '_live_update', v_table);
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each statement execute function private.broadcast_table_change()',
      v_table || '_live_update', v_table);
  end loop;
end;
$$;
