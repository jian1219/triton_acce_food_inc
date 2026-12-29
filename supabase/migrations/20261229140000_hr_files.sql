-- HR Files: a filing cabinet for every branch (BR-001, BR-002, ...) with the same 12 folders.
-- TAFI Admin and Super Admin see every cabinet; a Branch Admin sees and files only in their own.
-- The files themselves are in the private storage bucket "hr-files", not in the database, so the
-- database stays small. Every function checks the signed-in account (app_user).

create table public.hr_cabinet (
  branch_id uuid primary key references public.branch (id) on delete cascade,
  code text not null unique
);

create table public.hr_file (
  id uuid primary key,
  branch_id uuid not null references public.branch (id) on delete restrict,
  folder smallint not null check (folder between 1 and 12),
  -- Running number in the folder: BR-002-03-0007 is file 7 of folder 03 of BR-002.
  number integer not null,
  document_type text not null check (length(document_type) between 1 and 80),
  title text not null check (length(title) between 1 and 200),
  document_date date not null,
  notes text check (length(notes) <= 1000),
  file_name text not null check (length(file_name) between 1 and 255),
  content_type text not null,
  file_size bigint not null,
  uploaded_by uuid not null,
  uploaded_by_name text not null,
  uploaded_by_role text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A deleted file leaves the folder; the row and the stored file are kept so it can be brought back.
  deleted_at timestamptz,
  deleted_by uuid,
  unique (branch_id, folder, number)
);
create index hr_file_folder_date on public.hr_file (branch_id, folder, document_date desc) where deleted_at is null;
create index hr_file_created on public.hr_file (created_at desc) where deleted_at is null;

alter table public.hr_cabinet enable row level security;
alter table public.hr_file enable row level security;
revoke all on public.hr_cabinet, public.hr_file from public, anon, authenticated;

-- Cabinet codes: by the order the branches were added, and by itself for a new branch.
-- The head office is not a branch.
insert into public.hr_cabinet (branch_id, code)
select id, 'BR-' || lpad((row_number() over (order by created_at, id))::text, 3, '0')
from public.branch
where name <> 'TAFI - HO';

create function private.hr_cabinet_for_new_branch()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.name <> 'TAFI - HO' then
    perform pg_advisory_xact_lock(hashtext('hr_cabinet'));
    insert into public.hr_cabinet (branch_id, code)
    select new.id, 'BR-' || lpad((coalesce(max(substring(code from '\d+$')::integer), 0) + 1)::text, 3, '0')
    from public.hr_cabinet;
  end if;
  return null;
end;
$$;
create trigger hr_cabinet_for_new_branch after insert on public.branch
for each row execute function private.hr_cabinet_for_new_branch();

create trigger hr_file_live_update after insert or delete or update on public.hr_file
for each statement execute function private.broadcast_table_change();

create function private.hr_user()
returns public.app_user
language sql
stable security definer
set search_path to ''
as $$ select private.current_app_user(array['tafi_admin', 'super_admin', 'branch_admin']::public.app_role[]) $$;

-- The branch a call works on: always their own for a Branch Admin.
create function private.hr_scope(p_user public.app_user, p_branch_id uuid)
returns uuid
language plpgsql
stable security definer
set search_path to ''
as $$
begin
  if p_user.role = 'branch_admin' then
    if p_user.branch_id is null or p_branch_id is distinct from p_user.branch_id and p_branch_id is not null then
      raise exception 'You can only open the files of your own branch' using errcode = '42501';
    end if;
    return p_user.branch_id;
  end if;
  return p_branch_id;
end;
$$;

-- Who may change a file's details: TAFI Admin and Super Admin any file, a Branch Admin the ones they filed.
create function private.hr_can_edit(p_user public.app_user, p_file public.hr_file)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select p_user.role in ('tafi_admin', 'super_admin')
    or (p_file.branch_id = p_user.branch_id and p_file.uploaded_by = p_user.auth_user_id)
$$;

create function private.hr_next_number(p_branch_id uuid, p_folder smallint)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('hr_file:' || p_branch_id || ':' || p_folder));
  return (select coalesce(max(number), 0) + 1 from public.hr_file where branch_id = p_branch_id and folder = p_folder);
end;
$$;

-- Every cabinet the user may open, with its 12 folders.
create function public.hr_overview()
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $$
declare
  v_user public.app_user := private.hr_user();
  v_branch uuid := private.hr_scope(v_user, null);
  v_month timestamptz := date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'branch_id', c.branch_id, 'branch_name', b.name, 'code', c.code,
      'folders', (
        select jsonb_agg(jsonb_build_object(
          'folder', n, 'total', coalesce(s.total, 0), 'this_month', coalesce(s.this_month, 0), 'last_filed_at', s.last_filed_at
        ) order by n)
        from generate_series(1, 12) n
        left join (
          select f.folder, count(*) total, count(*) filter (where f.created_at >= v_month) this_month, max(f.created_at) last_filed_at
          from public.hr_file f where f.branch_id = c.branch_id and f.deleted_at is null group by f.folder
        ) s on s.folder = n
      )
    ) order by c.code), '[]'::jsonb)
    from public.hr_cabinet c
    join public.branch b on b.id = c.branch_id
    where v_branch is null or c.branch_id = v_branch
  );
end;
$$;

-- Files, newest document first (p_recent: last filed first). Every word of p_search must be in the
-- title, type, notes, file name, file number, branch or the name of who filed it.
create function public.hr_list_files(
  p_branch_id uuid default null,
  p_folder integer default null,
  p_search text default null,
  p_type text default null,
  p_from date default null,
  p_before date default null,
  p_recent boolean default false,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $$
declare
  v_user public.app_user := private.hr_user();
  v_branch uuid := private.hr_scope(v_user, p_branch_id);
  v_words text[] := regexp_split_to_array(lower(trim(coalesce(p_search, ''))), '\s+');
begin
  return (
    with found as (
      select f, b.name as branch_name, c.code,
        c.code || '-' || lpad(f.folder::text, 2, '0') || '-' || lpad(f.number::text, 4, '0') as reference
      from public.hr_file f
      join public.hr_cabinet c on c.branch_id = f.branch_id
      join public.branch b on b.id = f.branch_id
      where f.deleted_at is null
        and (v_branch is null or f.branch_id = v_branch)
        and (p_folder is null or f.folder = p_folder)
        and (p_type is null or f.document_type = p_type)
        and (p_from is null or f.document_date >= p_from)
        and (p_before is null or f.document_date < p_before)
    ), matched as (
      select * from found
      where not exists (
        select 1 from unnest(v_words) word
        where word <> '' and strpos(lower(concat_ws(' ', (f).title, (f).document_type, (f).notes, (f).file_name,
          reference, branch_name, (f).uploaded_by_name)), word) = 0
      )
    ), page as (
      select *, row_number() over (order by case when p_recent then (f).created_at end desc nulls last,
        (f).document_date desc, (f).created_at desc) as position
      from matched
      order by position
      limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from matched),
      'files', coalesce((select jsonb_agg(jsonb_build_object(
        'id', (f).id, 'branch_id', (f).branch_id, 'branch_name', branch_name, 'code', code, 'folder', (f).folder,
        'reference', reference, 'document_type', (f).document_type, 'title', (f).title,
        'document_date', (f).document_date, 'notes', (f).notes, 'file_name', (f).file_name,
        'content_type', (f).content_type, 'file_size', (f).file_size, 'uploaded_by_name', (f).uploaded_by_name,
        'uploaded_by_role', (f).uploaded_by_role, 'created_at', (f).created_at,
        'can_edit', private.hr_can_edit(v_user, f)
      ) order by position) from page), '[]'::jsonb)
    )
  );
end;
$$;

-- Adds the record of a file already uploaded to the bucket as "<branch id>/<file id>".
create function public.hr_add_file(
  p_id uuid,
  p_branch_id uuid,
  p_folder integer,
  p_document_type text,
  p_title text,
  p_document_date date,
  p_notes text,
  p_file_name text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user public.app_user := private.hr_user();
  v_branch uuid := private.hr_scope(v_user, p_branch_id);
  v_object storage.objects;
begin
  if v_branch is null or not exists (select 1 from public.hr_cabinet where branch_id = v_branch) then
    raise exception 'Choose a branch';
  end if;
  if p_folder is null or p_folder not between 1 and 12 then raise exception 'Choose a folder'; end if;
  if nullif(trim(p_document_type), '') is null then raise exception 'Choose the kind of document'; end if;
  if nullif(trim(p_title), '') is null then raise exception 'Enter a title'; end if;
  if p_document_date is null then raise exception 'Enter the date of the document'; end if;

  select * into v_object from storage.objects
  where bucket_id = 'hr-files' and name = v_branch || '/' || p_id and owner_id = v_user.auth_user_id::text;
  if not found then raise exception 'The file was not uploaded. Try again.'; end if;

  insert into public.hr_file (id, branch_id, folder, number, document_type, title, document_date, notes,
    file_name, content_type, file_size, uploaded_by, uploaded_by_name, uploaded_by_role)
  values (p_id, v_branch, p_folder, private.hr_next_number(v_branch, p_folder::smallint), trim(p_document_type), trim(p_title),
    p_document_date, nullif(trim(p_notes), ''), left(trim(p_file_name), 255),
    coalesce(v_object.metadata ->> 'mimetype', 'application/octet-stream'),
    coalesce((v_object.metadata ->> 'size')::bigint, 0),
    v_user.auth_user_id, v_user.full_name, v_user.role::text);
  return p_id;
end;
$$;

-- Corrects the details. Moving it to another folder gives it that folder's next number.
create function public.hr_update_file(
  p_id uuid,
  p_folder integer,
  p_document_type text,
  p_title text,
  p_document_date date,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user public.app_user := private.hr_user();
  v_file public.hr_file;
begin
  select * into v_file from public.hr_file where id = p_id and deleted_at is null for update;
  if not found or (v_user.role = 'branch_admin' and v_file.branch_id is distinct from v_user.branch_id) then
    raise exception 'This file is no longer in the folder';
  end if;
  if not private.hr_can_edit(v_user, v_file) then
    raise exception 'Only the person who added this file, or TAFI Admin, can change it' using errcode = '42501';
  end if;
  if p_folder is null or p_folder not between 1 and 12 then raise exception 'Choose a folder'; end if;
  if nullif(trim(p_document_type), '') is null then raise exception 'Choose the kind of document'; end if;
  if nullif(trim(p_title), '') is null then raise exception 'Enter a title'; end if;
  if p_document_date is null then raise exception 'Enter the date of the document'; end if;

  update public.hr_file set
    folder = p_folder,
    number = case when p_folder = v_file.folder then v_file.number else private.hr_next_number(v_file.branch_id, p_folder::smallint) end,
    document_type = trim(p_document_type), title = trim(p_title), document_date = p_document_date,
    notes = nullif(trim(p_notes), ''), updated_at = now()
  where id = p_id;
end;
$$;

create function public.hr_delete_file(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user public.app_user := private.current_app_user(array['tafi_admin', 'super_admin']::public.app_role[]);
  v_file public.hr_file;
begin
  update public.hr_file set deleted_at = now(), deleted_by = v_user.auth_user_id
  where id = p_id and deleted_at is null
  returning * into v_file;
  if not found then raise exception 'This file is no longer in the folder'; end if;
  perform private.audit('hr_file.delete', v_file.id, v_file.title,
    jsonb_build_object('branch_id', v_file.branch_id, 'folder', v_file.folder, 'number', v_file.number));
end;
$$;

-- The bucket. Files are at most 20 MB. Nobody can overwrite or remove a stored file from the app.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hr-files', 'hr-files', false, 20971520, array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);

create function public.hr_may_upload(p_path text)
returns boolean
language sql
stable security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.app_user u
    join public.hr_cabinet c on c.branch_id::text = split_part(p_path, '/', 1)
    where u.auth_user_id = auth.uid() and u.is_active
      and (u.role in ('tafi_admin', 'super_admin') or (u.role = 'branch_admin' and u.branch_id = c.branch_id))
  ) and p_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
$$;

-- A file with a record: by role and branch. One just uploaded, still without a record: who uploaded it.
create function public.hr_may_open(p_path text, p_owner text)
returns boolean
language sql
stable security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.app_user u
    join public.hr_file f on f.branch_id || '/' || f.id = p_path and f.deleted_at is null
    where u.auth_user_id = auth.uid() and u.is_active
      and (u.role in ('tafi_admin', 'super_admin') or (u.role = 'branch_admin' and u.branch_id = f.branch_id))
  ) or (p_owner = auth.uid()::text and public.hr_may_upload(p_path)
    and not exists (select 1 from public.hr_file f where f.branch_id || '/' || f.id = p_path))
$$;

create policy hr_files_upload on storage.objects for insert to authenticated
with check (bucket_id = 'hr-files' and public.hr_may_upload(name));
create policy hr_files_open on storage.objects for select to authenticated
using (bucket_id = 'hr-files' and public.hr_may_open(name, owner_id));

do $$
declare v_function text;
begin
  foreach v_function in array array[
    'private.hr_cabinet_for_new_branch()', 'private.hr_user()', 'private.hr_scope(public.app_user, uuid)',
    'private.hr_can_edit(public.app_user, public.hr_file)', 'private.hr_next_number(uuid, smallint)'
  ] loop
    execute 'revoke all on function ' || v_function || ' from public, anon, authenticated, service_role';
  end loop;
  foreach v_function in array array[
    'public.hr_overview()', 'public.hr_list_files(uuid, integer, text, text, date, date, boolean, integer, integer)',
    'public.hr_add_file(uuid, uuid, integer, text, text, date, text, text)',
    'public.hr_update_file(uuid, integer, text, text, date, text)', 'public.hr_delete_file(uuid)',
    'public.hr_may_upload(text)', 'public.hr_may_open(text, text)'
  ] loop
    execute 'revoke all on function ' || v_function || ' from public, anon, service_role';
    execute 'grant execute on function ' || v_function || ' to authenticated';
  end loop;
end;
$$;
