-- Super Admin > Workspace pages also has the Owner: pages, tabs and boxes of the Owner dashboard can be
-- hidden and shown again, like the other workspaces (20261223100000_workspace_hidden_pages).
-- public.my_hidden_workspace_pages already answers for every role.

alter table public.workspace_hidden_page drop constraint workspace_hidden_page_workspace_check;
alter table public.workspace_hidden_page add constraint workspace_hidden_page_workspace_check
  check (workspace in ('tafi_admin', 'accountant', 'branch_admin', 'owner'));

do $m$
declare
  v_old constant text := '''tafi_admin'', ''accountant'', ''branch_admin''';
  v_def text := replace(pg_get_functiondef('public.sa_set_workspace_pages_hidden(text, text[], boolean)'::regprocedure), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'Expected one match in sa_set_workspace_pages_hidden';
  end if;
  execute replace(v_def, v_old, v_old || ', ''owner''');
end;
$m$;
