-- Store Manager app > Team: today's time in and time out of each employee.
--
-- * The Store Manager's session may now call branch_admin_get_facial_attendance_progress (today's
--   scans of their own branch only; the function takes the branch from the session).
-- * A new or deleted scan tells open screens to refresh. Before, only employee_attendance did, and
--   that is not written until the first time out.

insert into private.device_scope_rpc (scope, rpc_name)
values ('store_manager', 'branch_admin_get_facial_attendance_progress')
on conflict do nothing;

create trigger branch_facial_attendance_punch_live_update
after insert or update or delete on public.branch_facial_attendance_punch
for each statement execute function private.broadcast_table_change();
