-- Stock count forms: TAFI sends a form to a branch, the Branch Admin enters the stock they
-- actually have on hand and submits it, then TAFI reviews it and applies the counts as the
-- branch's stock (each change is written to tafi_admin_branch_inventory_adjustment_history).

create table public.branch_stock_count (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branch(id) on delete cascade,
  title text not null,
  note text not null default '',
  due_date date,
  status text not null default 'sent'
    check (status in ('sent', 'submitted', 'applied', 'cancelled')),
  sent_by_tafi_admin_id uuid references public.tafi_admin(id) on delete set null,
  sent_at timestamptz not null default now(),
  submitted_by_branch_admin_id uuid references public.branch_admin(id) on delete set null,
  submitted_at timestamptz,
  applied_by_tafi_admin_id uuid references public.tafi_admin(id) on delete set null,
  applied_at timestamptz,
  return_note text not null default ''
);

create index branch_stock_count_branch_idx on public.branch_stock_count (branch_id, sent_at desc);

create table public.branch_stock_count_item (
  count_id uuid not null references public.branch_stock_count(id) on delete cascade,
  branch_inventory_id uuid not null references public.branch_inventory(id) on delete cascade,
  stock_no text not null default '',
  item_description text not null default '',
  unit_of_measure text not null default '',
  category text not null default '',
  counted_qty numeric(14, 3) check (counted_qty is null or counted_qty >= 0),
  previous_available numeric(14, 3),
  primary key (count_id, branch_inventory_id)
);

alter table public.branch_stock_count enable row level security;
alter table public.branch_stock_count_item enable row level security;
revoke all on public.branch_stock_count from public, anon, authenticated;
revoke all on public.branch_stock_count_item from public, anon, authenticated;

-- Session helpers -----------------------------------------------------------------------

create or replace function private.stock_count_tafi_admin_id(p_session_token uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  select admin_session.tafi_admin_id
  into v_id
  from public.tafi_admin_session as admin_session
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if v_id is null then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;
  return v_id;
end;
$function$;

create or replace function private.stock_count_branch_admin(p_session_token uuid, out branch_admin_id uuid, out branch_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  select branch_admin.id, branch_admin.branch_id
  into branch_admin_id, branch_id
  from public.branch_admin_session as admin_session
  join public.branch_admin as branch_admin
    on branch_admin.id = admin_session.branch_admin_id
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if branch_admin_id is null then
    raise exception 'Branch Admin session is invalid or expired' using errcode = '28000';
  end if;
end;
$function$;

revoke all on function private.stock_count_tafi_admin_id(uuid) from public, anon, authenticated;
revoke all on function private.stock_count_branch_admin(uuid) from public, anon, authenticated;

-- TAFI Admin ------------------------------------------------------------------------------

create or replace function public.tafi_admin_send_stock_count(
  p_session_token uuid,
  p_branch_ids uuid[],
  p_stock_inventory_ids uuid[],
  p_title text,
  p_note text default '',
  p_due_date date default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin_id uuid := private.stock_count_tafi_admin_id(p_session_token);
  v_branch_id uuid;
  v_count_id uuid;
  v_sent integer := 0;
begin
  if p_branch_ids is null or cardinality(p_branch_ids) = 0 then
    raise exception 'Choose at least one branch';
  end if;
  if p_stock_inventory_ids is null or cardinality(p_stock_inventory_ids) = 0 then
    raise exception 'Choose at least one item to count';
  end if;
  if nullif(btrim(p_title), '') is null then
    raise exception 'Give the form a title';
  end if;

  foreach v_branch_id in array p_branch_ids loop
    if not exists (select 1 from public.branch where id = v_branch_id) then
      raise exception 'A selected branch no longer exists';
    end if;

    insert into public.branch_stock_count (branch_id, title, note, due_date, sent_by_tafi_admin_id)
    values (v_branch_id, btrim(p_title), coalesce(btrim(p_note), ''), p_due_date, v_admin_id)
    returning id into v_count_id;

    insert into public.branch_stock_count_item (
      count_id, branch_inventory_id, stock_no, item_description, unit_of_measure, category
    )
    select v_count_id,
           branch_stock.id,
           coalesce(stock.stock_no, branch_stock.local_stock_no, ''),
           coalesce(stock.item_description, branch_stock.local_item_description, ''),
           coalesce(stock.unit_of_measure, branch_stock.local_unit_of_measure, ''),
           coalesce(inventory.category, branch_stock.local_category, '')
    from public.branch_inventory as branch_stock
    join public.tafi_stock_inventory as stock
      on stock.id = branch_stock.stock_inventory_id
    left join public.inventory_information as inventory
      on inventory.id = stock.inventory_id
    where branch_stock.branch_id = v_branch_id
      and branch_stock.stock_inventory_id = any(p_stock_inventory_ids);

    if not found then
      raise exception 'None of the chosen items are in this branch''s inventory';
    end if;

    v_sent := v_sent + 1;
  end loop;

  return v_sent;
end;
$function$;

create or replace function public.tafi_admin_list_stock_counts(p_session_token uuid)
returns table (
  count_id uuid,
  branch_id uuid,
  branch_name text,
  title text,
  note text,
  due_date date,
  status text,
  sent_at timestamptz,
  submitted_at timestamptz,
  submitted_by text,
  applied_at timestamptz,
  return_note text,
  item_count integer,
  counted_count integer
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.stock_count_tafi_admin_id(p_session_token);

  return query
  select stock_count.id,
         stock_count.branch_id,
         branch.name,
         stock_count.title,
         stock_count.note,
         stock_count.due_date,
         stock_count.status,
         stock_count.sent_at,
         stock_count.submitted_at,
         branch_admin.name,
         stock_count.applied_at,
         stock_count.return_note,
         (select count(*)::integer from public.branch_stock_count_item as item where item.count_id = stock_count.id),
         (select count(*)::integer from public.branch_stock_count_item as item
           where item.count_id = stock_count.id and item.counted_qty is not null)
  from public.branch_stock_count as stock_count
  join public.branch as branch
    on branch.id = stock_count.branch_id
  left join public.branch_admin as branch_admin
    on branch_admin.id = stock_count.submitted_by_branch_admin_id
  order by stock_count.sent_at desc;
end;
$function$;

create or replace function public.tafi_admin_list_stock_count_items(p_session_token uuid, p_count_id uuid)
returns table (
  branch_inventory_id uuid,
  stock_no text,
  item_description text,
  unit_of_measure text,
  category text,
  counted_qty numeric,
  current_available numeric,
  previous_available numeric
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.stock_count_tafi_admin_id(p_session_token);

  return query
  select item.branch_inventory_id,
         item.stock_no,
         item.item_description,
         item.unit_of_measure,
         item.category,
         item.counted_qty,
         branch_stock.available,
         item.previous_available
  from public.branch_stock_count_item as item
  join public.branch_inventory as branch_stock
    on branch_stock.id = item.branch_inventory_id
  where item.count_id = p_count_id
  order by item.category, item.item_description;
end;
$function$;

-- Apply the submitted counts as the branch's stock.
create or replace function public.tafi_admin_apply_stock_count(p_session_token uuid, p_count_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin_id uuid := private.stock_count_tafi_admin_id(p_session_token);
  v_status text;
  v_branch_name text;
  v_changed integer := 0;
  v_item record;
begin
  select stock_count.status, branch.name
  into v_status, v_branch_name
  from public.branch_stock_count as stock_count
  join public.branch as branch on branch.id = stock_count.branch_id
  where stock_count.id = p_count_id
  for update of stock_count;

  if v_status is null then
    raise exception 'The stock count form was not found';
  end if;
  if v_status <> 'submitted' then
    raise exception 'Only a submitted stock count can be applied';
  end if;

  for v_item in
    select item.branch_inventory_id,
           item.counted_qty,
           item.stock_no,
           item.item_description,
           item.unit_of_measure,
           branch_stock.available,
           branch_stock.branch_id
    from public.branch_stock_count_item as item
    join public.branch_inventory as branch_stock
      on branch_stock.id = item.branch_inventory_id
    where item.count_id = p_count_id
      and item.counted_qty is not null
    for update of branch_stock
  loop
    update public.branch_stock_count_item
    set previous_available = v_item.available
    where count_id = p_count_id
      and branch_inventory_id = v_item.branch_inventory_id;

    if v_item.available is distinct from v_item.counted_qty then
      update public.branch_inventory
      set available = v_item.counted_qty
      where id = v_item.branch_inventory_id;

      insert into public.tafi_admin_branch_inventory_adjustment_history (
        branch_inventory_id, branch_id, branch_name, stock_no, item_description,
        unit_of_measure, previous_available, new_available, adjusted_by_tafi_admin_id
      )
      values (
        v_item.branch_inventory_id, v_item.branch_id, v_branch_name, v_item.stock_no,
        v_item.item_description, v_item.unit_of_measure, v_item.available, v_item.counted_qty, v_admin_id
      );
      v_changed := v_changed + 1;
    end if;
  end loop;

  update public.branch_stock_count
  set status = 'applied',
      applied_at = now(),
      applied_by_tafi_admin_id = v_admin_id
  where id = p_count_id;

  return v_changed;
end;
$function$;

-- Send a submitted form back to the branch to fix, or cancel a form that is not applied yet.
create or replace function public.tafi_admin_update_stock_count_status(
  p_session_token uuid,
  p_count_id uuid,
  p_action text,
  p_note text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
begin
  perform private.stock_count_tafi_admin_id(p_session_token);

  select status into v_status
  from public.branch_stock_count
  where id = p_count_id
  for update;

  if v_status is null then
    raise exception 'The stock count form was not found';
  end if;
  if v_status = 'applied' then
    raise exception 'This stock count is already applied and can no longer change';
  end if;

  if p_action = 'return' then
    if v_status <> 'submitted' then
      raise exception 'Only a submitted stock count can be sent back';
    end if;
    update public.branch_stock_count
    set status = 'sent',
        return_note = coalesce(btrim(p_note), ''),
        submitted_at = null,
        submitted_by_branch_admin_id = null
    where id = p_count_id;
  elsif p_action = 'cancel' then
    update public.branch_stock_count
    set status = 'cancelled'
    where id = p_count_id;
  else
    raise exception 'Unknown action';
  end if;

  return true;
end;
$function$;

-- Branch Admin ----------------------------------------------------------------------------

create or replace function public.branch_admin_list_stock_counts(p_session_token uuid)
returns table (
  count_id uuid,
  title text,
  note text,
  due_date date,
  status text,
  sent_at timestamptz,
  submitted_at timestamptz,
  applied_at timestamptz,
  return_note text,
  item_count integer,
  counted_count integer
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_branch_id uuid := (private.stock_count_branch_admin(p_session_token)).branch_id;
begin
  return query
  select stock_count.id,
         stock_count.title,
         stock_count.note,
         stock_count.due_date,
         stock_count.status,
         stock_count.sent_at,
         stock_count.submitted_at,
         stock_count.applied_at,
         stock_count.return_note,
         (select count(*)::integer from public.branch_stock_count_item as item where item.count_id = stock_count.id),
         (select count(*)::integer from public.branch_stock_count_item as item
           where item.count_id = stock_count.id and item.counted_qty is not null)
  from public.branch_stock_count as stock_count
  where stock_count.branch_id = v_branch_id
    and stock_count.status <> 'cancelled'
  order by (stock_count.status = 'sent') desc, stock_count.sent_at desc;
end;
$function$;

create or replace function public.branch_admin_list_stock_count_items(p_session_token uuid, p_count_id uuid)
returns table (
  branch_inventory_id uuid,
  stock_no text,
  item_description text,
  unit_of_measure text,
  category text,
  counted_qty numeric
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_branch_id uuid := (private.stock_count_branch_admin(p_session_token)).branch_id;
begin
  if not exists (
    select 1 from public.branch_stock_count
    where id = p_count_id and branch_id = v_branch_id
  ) then
    raise exception 'The stock count form was not found';
  end if;

  return query
  select item.branch_inventory_id,
         item.stock_no,
         item.item_description,
         item.unit_of_measure,
         item.category,
         item.counted_qty
  from public.branch_stock_count_item as item
  where item.count_id = p_count_id
  order by item.category, item.item_description;
end;
$function$;

-- Save counts (draft), and submit when p_submit is true. p_items: [{branch_inventory_id, counted_qty}]
create or replace function public.branch_admin_save_stock_count(
  p_session_token uuid,
  p_count_id uuid,
  p_items jsonb,
  p_submit boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_branch_admin_id uuid;
  v_branch_id uuid;
  v_status text;
  v_missing integer;
begin
  select session.branch_admin_id, session.branch_id
  into v_branch_admin_id, v_branch_id
  from private.stock_count_branch_admin(p_session_token) as session;

  select status into v_status
  from public.branch_stock_count
  where id = p_count_id
    and branch_id = v_branch_id
  for update;

  if v_status is null then
    raise exception 'The stock count form was not found';
  end if;
  if v_status <> 'sent' then
    raise exception 'This stock count is already submitted';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'No counts were sent';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as entry(branch_inventory_id uuid, counted_qty numeric)
    where entry.counted_qty is not null
      and (entry.counted_qty < 0
        or entry.counted_qty > 99999999999.999
        or entry.counted_qty <> round(entry.counted_qty, 3))
  ) then
    raise exception 'Counts must be zero or more, with at most three decimal places';
  end if;

  update public.branch_stock_count_item as item
  set counted_qty = entry.counted_qty
  from jsonb_to_recordset(p_items) as entry(branch_inventory_id uuid, counted_qty numeric)
  where item.count_id = p_count_id
    and item.branch_inventory_id = entry.branch_inventory_id;

  if p_submit then
    select count(*) into v_missing
    from public.branch_stock_count_item
    where count_id = p_count_id and counted_qty is null;

    if v_missing > 0 then
      raise exception 'Enter a count for every item before submitting (% left). Enter 0 if you have none.', v_missing;
    end if;

    update public.branch_stock_count
    set status = 'submitted',
        submitted_at = now(),
        submitted_by_branch_admin_id = v_branch_admin_id
    where id = p_count_id;
  end if;

  return true;
end;
$function$;

do $grants$
declare
  v_signature text;
begin
  foreach v_signature in array array[
    'public.tafi_admin_send_stock_count(uuid, uuid[], uuid[], text, text, date)',
    'public.tafi_admin_list_stock_counts(uuid)',
    'public.tafi_admin_list_stock_count_items(uuid, uuid)',
    'public.tafi_admin_apply_stock_count(uuid, uuid)',
    'public.tafi_admin_update_stock_count_status(uuid, uuid, text, text)',
    'public.branch_admin_list_stock_counts(uuid)',
    'public.branch_admin_list_stock_count_items(uuid, uuid)',
    'public.branch_admin_save_stock_count(uuid, uuid, jsonb, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_signature);
    execute format('grant execute on function %s to authenticated', v_signature);
  end loop;
end;
$grants$;
