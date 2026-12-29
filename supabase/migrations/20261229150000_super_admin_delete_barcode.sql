-- The Super Admin can delete any TAFI barcode item, also one that still has stock.
--  - Never delivered: the barcode, its batches and its stock-in records are removed. A copy of the
--    batches stays in the audit log.
--  - Already delivered (or with a receipt photo): the stock left is taken out as a correction and the
--    barcode is hidden from every barcode list, so deliveries and the stock card stay correct.
--    It shows again by itself when stock comes in on it (received again, or put back from a HOITF).
--  - On a delivery that is still being prepared: refused until that delivery is done or the item is
--    taken off it.
-- TAFI Admin still deletes zero-count barcodes only (tafi_admin_delete_stock_in_scan).

alter table public.tafi_admin_stock_in_scans add column if not exists deleted_at timestamptz;

create or replace function private.tafi_barcode_show_again()
 returns trigger
 language plpgsql
 set search_path to ''
as $$
begin
  new.deleted_at := null;
  return new;
end;
$$;
revoke all on function private.tafi_barcode_show_again() from public, anon, authenticated;

drop trigger if exists tafi_barcode_show_again on public.tafi_admin_stock_in_scans;
create trigger tafi_barcode_show_again
  before update on public.tafi_admin_stock_in_scans
  for each row when (new.deleted_at is not null and new.scan_count > 0)
  execute function private.tafi_barcode_show_again();

-- What deleting this barcode would do. Shown before the Super Admin confirms.
create or replace function private.tafi_barcode_delete_check(p_barcode text)
 returns jsonb
 language sql
 stable
 set search_path to ''
as $$
  select jsonb_build_object(
    'barcode', s.barcode, 'stock_no', s.stock_no, 'item_description', s.item_description,
    'unit_of_measure', s.unit_of_measure, 'count', s.scan_count,
    'keeps_history',
      exists (select 1 from public.tafi_stock_batch_movement m where m.barcode = s.barcode and m.movement_type <> 'adjustment')
      or exists (select 1 from public.tafi_stock_request_preparation_items i where i.barcode = s.barcode)
      or exists (select 1 from public.tafi_stock_batch b join public.tafi_stock_batch_receipt r on r.batch_id = b.id where b.barcode = s.barcode),
    'preparing_for', (
      select string_agg(distinct coalesce(branch.name, 'a branch'), ', ')
      from public.tafi_stock_request_preparation_items i
      join public.tafi_stock_request_preparations p on p.id = i.preparation_id and p.status = 'preparing'
      left join public.branch_stock_requests q on q.preparation_id = p.id
      left join public.branch on branch.id = q.branch_id
      where i.barcode = s.barcode))
  from public.tafi_admin_stock_in_scans s
  where s.barcode = p_barcode and s.deleted_at is null;
$$;
revoke all on function private.tafi_barcode_delete_check(text) from public, anon, authenticated;

create or replace function public.sa_check_tafi_barcode_delete(p_barcode text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $$
declare
  v_check jsonb;
begin
  perform private.require_super_admin();
  v_check := private.tafi_barcode_delete_check(btrim(p_barcode));
  if v_check is null then
    raise exception 'The barcode was not found in Barcode Inventory.';
  end if;
  return v_check;
end;
$$;

-- p_count is the count the Super Admin saw when confirming: if stock moved since, nothing is deleted.
create or replace function public.sa_delete_tafi_barcode(p_barcode text, p_count bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_barcode text := nullif(btrim(p_barcode), '');
  v_scan public.tafi_admin_stock_in_scans;
  v_check jsonb;
  v_left bigint;
  v_batches jsonb;
begin
  perform private.require_super_admin();
  select * into v_scan from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode for update;
  v_check := private.tafi_barcode_delete_check(v_barcode);
  if v_check is null then
    raise exception 'The barcode was not found in Barcode Inventory.';
  end if;
  if p_count is distinct from v_scan.scan_count then
    raise exception 'The count of this barcode is now %. Check it and try again.', v_scan.scan_count;
  end if;
  if v_check ->> 'preparing_for' is not null then
    raise exception 'This barcode is on a delivery being prepared for %. Finish that delivery or take the item off it first.',
      v_check ->> 'preparing_for';
  end if;

  select jsonb_agg(jsonb_build_object('batch', private.tafi_batch_label(b.id), 'received_at', b.received_at,
      'quantity_in', b.quantity_in, 'quantity_remaining', b.quantity_remaining, 'unit_cost', b.unit_cost,
      'reference', b.reference, 'note', b.note, 'source', b.source) order by b.received_at, b.id),
    coalesce(sum(b.quantity_remaining), 0)
  into v_batches, v_left
  from public.tafi_stock_batch b where b.barcode = v_barcode;

  if (v_check ->> 'keeps_history')::boolean then
    if v_left > 0 then
      perform private.tafi_batch_consume(v_barcode, v_left, 'adjustment', null, null, null, '', 'Barcode deleted by Super Admin');
    end if;
    update public.tafi_admin_stock_in_scans set scan_count = 0, deleted_at = now(), updated_at = now() where barcode = v_barcode;
  else
    delete from public.tafi_stock_batch_movement m where m.barcode = v_barcode;
    delete from public.tafi_stock_batch b where b.barcode = v_barcode;
    delete from public.tafi_admin_stock_in_scans s where s.barcode = v_barcode;
  end if;

  perform private.audit('tafi_barcode_deleted', null, v_barcode, jsonb_build_object(
    'stock_no', v_scan.stock_no, 'item_description', v_scan.item_description, 'count', v_scan.scan_count,
    'history_kept', v_check -> 'keeps_history', 'batches', v_batches));
  return v_check;
end;
$$;

revoke all on function public.sa_check_tafi_barcode_delete(text) from public, anon, service_role;
revoke all on function public.sa_delete_tafi_barcode(text, bigint) from public, anon, service_role;
grant execute on function public.sa_check_tafi_barcode_delete(text) to authenticated;
grant execute on function public.sa_delete_tafi_barcode(text, bigint) to authenticated;

-- Deleted barcodes leave the three barcode lists.
do $m$
declare
  f record;
  v_def text;
begin
  for f in select * from (values
    ('public.tafi_admin_list_stock_in_scans(uuid)', '  from public.tafi_admin_stock_in_scans as saved' || chr(10), 'saved'),
    ('public.accountant_list_tafi_barcode_inventory(uuid)', '  from public.tafi_admin_stock_in_scans as saved' || chr(10), 'saved'),
    ('public.sa_list_tafi_barcodes()', '  from public.tafi_admin_stock_in_scans s' || chr(10), 's')
  ) as t(sig, old, alias) loop
    v_def := replace(pg_get_functiondef(f.sig::regprocedure), chr(13), '');
    if (length(v_def) - length(replace(v_def, f.old, ''))) <> length(f.old) then
      raise exception 'Expected one match in %', f.sig;
    end if;
    execute replace(v_def, f.old, f.old || '  where ' || f.alias || '.deleted_at is null' || chr(10));
  end loop;
end
$m$;

notify pgrst, 'reload schema';
