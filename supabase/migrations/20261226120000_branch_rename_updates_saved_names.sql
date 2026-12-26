-- Renaming a branch (Super Admin > Control Center > Branches) now carries the new name into
-- every table that keeps its own copy of the branch name, so forms, PDFs and Excel exports
-- (stock card, stock out, attendance submissions, inventory adjustments) all show the new name.
-- Also fixes the rows still saved under the old "Tuna Republic ..." names.
-- "TAFI - HO" cannot be renamed: the app finds the head office by that name.

create or replace function private.sync_branch_name_copies(p_branch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_barcode text;
begin
  select name into v_name from public.branch where id = p_branch_id;
  if v_name is null then return; end if;

  update public.branch_employee_attendance_submission
  set branch_name = v_name
  where branch_id = p_branch_id and branch_name is distinct from v_name;

  update public.tafi_admin_branch_inventory_adjustment_history
  set branch_name = v_name
  where branch_id = p_branch_id and branch_name is distinct from v_name;

  -- Stock out records are rebuilt from the batch movements, per barcode.
  for v_barcode in
    with changed as (
      update public.tafi_stock_batch_movement
      set branch_name = v_name
      where branch_id = p_branch_id and branch_name is distinct from v_name
      returning barcode
    )
    select distinct barcode from changed
  loop
    perform private.tafi_batch_sync(v_barcode);
  end loop;
end;
$$;

revoke all on function private.sync_branch_name_copies(uuid) from public, anon, authenticated;

create or replace function public.sa_save_branch(p_branch_id uuid, p_name text, p_location text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_branch_id;
  v_name text := trim(p_name);
  v_old_name text;
begin
  perform private.require_super_admin();
  if v_name = '' or v_name is null then raise exception 'Branch name is required' using errcode = '22023'; end if;
  if v_id is null then
    insert into public.branch (name, location) values (v_name, coalesce(trim(p_location), '')) returning id into v_id;
    perform private.audit('branch_created', v_id, v_name);
  else
    select name into v_old_name from public.branch where id = v_id;
    if not found then raise exception 'Branch not found' using errcode = 'P0002'; end if;
    if trim(v_old_name) = 'TAFI - HO' and v_name <> 'TAFI - HO' then
      raise exception 'The head office name "TAFI - HO" cannot be changed' using errcode = '22023';
    end if;
    update public.branch set name = v_name, location = coalesce(trim(p_location), '') where id = v_id;
    if v_old_name is distinct from v_name then
      perform private.sync_branch_name_copies(v_id);
    end if;
    perform private.audit('branch_updated', v_id, v_name);
  end if;
  return v_id;
end;
$$;

-- Bring the rows saved under old names up to date now.
do $$
declare
  v_branch_id uuid;
begin
  for v_branch_id in select id from public.branch loop
    perform private.sync_branch_name_copies(v_branch_id);
  end loop;
end;
$$;
