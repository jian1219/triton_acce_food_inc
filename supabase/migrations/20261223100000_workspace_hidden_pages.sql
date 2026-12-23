-- Super Admin > Workspace pages: hide sidebar pages of the TAFI Admin, Accountant and Branch Admin
-- workspaces (for example pages that need hardware the company does not have yet), and show them
-- again later. A hidden page is left out of that workspace's sidebar and page search; nothing is
-- deleted. page_name is the page's `name` in the workspace's navigation (src/Pages/.../*Dashboard*.jsx).

create table if not exists public.workspace_hidden_page (
  workspace text not null check (workspace in ('tafi_admin', 'accountant', 'branch_admin')),
  page_name text not null check (length(page_name) between 1 and 120),
  hidden_by uuid,
  hidden_at timestamptz not null default now(),
  primary key (workspace, page_name)
);
alter table public.workspace_hidden_page enable row level security;
revoke all on public.workspace_hidden_page from public, anon, authenticated;

-- Super Admin: every hidden page.
create or replace function public.sa_list_workspace_hidden_pages()
returns table (workspace text, page_name text, hidden_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select h.workspace, h.page_name, h.hidden_at
  from public.workspace_hidden_page h
  order by h.workspace, h.page_name;
end;
$$;

-- Super Admin: hide (p_hidden = true) or show pages of one workspace. Returns how many changed.
create or replace function public.sa_set_workspace_pages_hidden(p_workspace text, p_page_names text[], p_hidden boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_count integer := 0;
  v_changed integer;
begin
  perform private.require_super_admin();
  if p_workspace not in ('tafi_admin', 'accountant', 'branch_admin') then
    raise exception 'Unknown workspace' using errcode = '22023';
  end if;
  if p_page_names is null or cardinality(p_page_names) = 0 then
    raise exception 'Choose at least one page' using errcode = '22023';
  end if;
  foreach v_name in array p_page_names loop
    v_name := btrim(v_name);
    continue when v_name is null or v_name = '';
    if coalesce(p_hidden, false) then
      insert into public.workspace_hidden_page (workspace, page_name, hidden_by, hidden_at)
      values (p_workspace, v_name, auth.uid(), now())
      on conflict do nothing;
    else
      delete from public.workspace_hidden_page h where h.workspace = p_workspace and h.page_name = v_name;
    end if;
    get diagnostics v_changed = row_count;
    if v_changed > 0 then
      perform private.audit(
        case when coalesce(p_hidden, false) then 'workspace_page_hidden' else 'workspace_page_shown' end,
        null, v_name, jsonb_build_object('workspace', p_workspace));
      v_count := v_count + v_changed;
    end if;
  end loop;
  return v_count;
end;
$$;

-- Any signed-in workspace user: the pages hidden from their own workspace (empty for other roles).
create or replace function public.my_hidden_workspace_pages()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(h.page_name order by h.page_name), '{}')
  from public.app_user u
  join public.workspace_hidden_page h on h.workspace = u.role::text
  where u.auth_user_id = auth.uid() and u.is_active;
$$;

revoke all on function public.sa_list_workspace_hidden_pages() from public, anon;
revoke all on function public.sa_set_workspace_pages_hidden(text, text[], boolean) from public, anon;
revoke all on function public.my_hidden_workspace_pages() from public, anon;
grant execute on function public.sa_list_workspace_hidden_pages() to authenticated;
grant execute on function public.sa_set_workspace_pages_hidden(text, text[], boolean) to authenticated;
grant execute on function public.my_hidden_workspace_pages() to authenticated;
