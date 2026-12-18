-- Memos from TAFI Admin, shown in every phone app's menu (TAFI Admin, Branch Admin, Store Manager,
-- Employee), with a phone notification when one is posted.
--
-- TAFI Admin writes them in TAFI Connect > Memo (signed in with a TAFI Admin session token). The
-- phone apps read them through app_list_memos / app_get_memo_attachment, signed in with Supabase
-- Auth. A memo is published as soon as it is saved, and pushed to every active Branch Admin,
-- Store Manager and Employee account.

create table if not exists public.tafi_memo (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  body text,
  attachment_name text,
  attachment_content_type text,
  attachment_data bytea,
  created_by_tafi_admin_id uuid references public.tafi_admin (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint tafi_memo_subject_check check (char_length(btrim(subject)) between 1 and 200),
  constraint tafi_memo_body_length_check check (body is null or char_length(body) <= 20000),
  constraint tafi_memo_attachment_shape_check check (
    (attachment_name is null and attachment_content_type is null and attachment_data is null)
    or (attachment_name is not null and attachment_content_type is not null and attachment_data is not null)),
  constraint tafi_memo_attachment_name_check check (
    attachment_name is null or char_length(btrim(attachment_name)) between 1 and 255),
  constraint tafi_memo_attachment_size_check check (
    attachment_data is null or octet_length(attachment_data) between 1 and 20971520),
  constraint tafi_memo_attachment_type_check check (attachment_content_type is null or attachment_content_type in (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg', 'image/png', 'image/webp', 'text/plain'))
);

create index if not exists tafi_memo_created_at_idx on public.tafi_memo (created_at desc);

alter table public.tafi_memo enable row level security;
revoke all on public.tafi_memo from public, anon, authenticated;

-- The TAFI Admin behind a session token, or an error.
create or replace function private.tafi_admin_from_session(p_session_token uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tafi_admin_id uuid;
begin
  select admin_session.tafi_admin_id into v_tafi_admin_id
  from public.tafi_admin_session as admin_session
  where admin_session.session_token = p_session_token
    and admin_session.expires_at > now();
  if not found then
    raise exception 'Invalid or expired TAFI Admin session' using errcode = '28000';
  end if;
  return v_tafi_admin_id;
end;
$$;

revoke all on function private.tafi_admin_from_session(uuid) from public, anon, authenticated;

-- TAFI Admin: every memo, newest first (no file contents).
create or replace function public.tafi_admin_list_memos(p_session_token uuid, p_limit integer default 100)
returns table (
  memo_id uuid,
  subject text,
  body text,
  attachment_name text,
  attachment_content_type text,
  attachment_size_bytes integer,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_from_session(p_session_token);
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'Memo page size must be between 1 and 200';
  end if;

  return query
  select memo.id, memo.subject, memo.body, memo.attachment_name, memo.attachment_content_type,
    octet_length(memo.attachment_data), memo.created_at
  from public.tafi_memo as memo
  order by memo.created_at desc
  limit p_limit;
end;
$$;

-- TAFI Admin: post a memo (subject, and text and/or one file). Published right away.
create or replace function public.tafi_admin_create_memo(
  p_session_token uuid,
  p_subject text,
  p_body text,
  p_attachment_name text,
  p_attachment_content_type text,
  p_attachment_base64 text
)
returns uuid
language plpgsql
security definer
set search_path = ''
set statement_timeout = '60s'
as $$
declare
  v_tafi_admin_id uuid := private.tafi_admin_from_session(p_session_token);
  v_subject text := nullif(btrim(p_subject), '');
  v_body text := nullif(btrim(p_body), '');
  v_attachment_data bytea;
  v_memo_id uuid;
begin
  if v_subject is null or char_length(v_subject) > 200 then
    raise exception 'Enter a memo subject (up to 200 characters)';
  end if;
  if v_body is not null and char_length(v_body) > 20000 then
    raise exception 'Memo text must be 20,000 characters or fewer';
  end if;

  if p_attachment_base64 is null then
    if p_attachment_name is not null or p_attachment_content_type is not null then
      raise exception 'Attachment name and type require an attachment file';
    end if;
  else
    if nullif(btrim(p_attachment_name), '') is null or char_length(btrim(p_attachment_name)) > 255 then
      raise exception 'Attachment name must be between 1 and 255 characters';
    end if;
    if p_attachment_content_type is null or p_attachment_content_type not in (
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'image/jpeg', 'image/png', 'image/webp', 'text/plain'
    ) then
      raise exception 'Choose a supported image or document file';
    end if;
    if length(p_attachment_base64) = 0 or length(p_attachment_base64) > 27962028 then
      raise exception 'Memo attachments must be no larger than 20 MB';
    end if;
    v_attachment_data := decode(p_attachment_base64, 'base64');
    if octet_length(v_attachment_data) = 0 or octet_length(v_attachment_data) > 20971520 then
      raise exception 'Memo attachments must be no larger than 20 MB';
    end if;
  end if;

  if v_body is null and v_attachment_data is null then
    raise exception 'Write the memo or attach its file';
  end if;

  insert into public.tafi_memo (subject, body, attachment_name, attachment_content_type, attachment_data, created_by_tafi_admin_id)
  values (v_subject, v_body, nullif(btrim(p_attachment_name), ''), p_attachment_content_type, v_attachment_data, v_tafi_admin_id)
  returning id into v_memo_id;

  return v_memo_id;
end;
$$;

-- TAFI Admin: the file of one memo.
create or replace function public.tafi_admin_get_memo_attachment(p_session_token uuid, p_memo_id uuid)
returns table (file_name text, content_type text, file_base64 text)
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '60s'
as $$
begin
  perform private.tafi_admin_from_session(p_session_token);

  return query
  select memo.attachment_name, memo.attachment_content_type, encode(memo.attachment_data, 'base64')
  from public.tafi_memo as memo
  where memo.id = p_memo_id and memo.attachment_data is not null;

  if not found then
    raise exception 'This memo has no file' using errcode = 'P0002';
  end if;
end;
$$;

-- TAFI Admin: delete a memo (it disappears from the phone apps too).
create or replace function public.tafi_admin_delete_memo(p_session_token uuid, p_memo_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.tafi_admin_from_session(p_session_token);
  delete from public.tafi_memo where id = p_memo_id;
  if not found then
    raise exception 'Memo not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.tafi_admin_list_memos(uuid, integer) from public, anon;
revoke all on function public.tafi_admin_create_memo(uuid, text, text, text, text, text) from public, anon;
revoke all on function public.tafi_admin_get_memo_attachment(uuid, uuid) from public, anon;
revoke all on function public.tafi_admin_delete_memo(uuid, uuid) from public, anon;
grant execute on function public.tafi_admin_list_memos(uuid, integer) to authenticated;
grant execute on function public.tafi_admin_create_memo(uuid, text, text, text, text, text) to authenticated;
grant execute on function public.tafi_admin_get_memo_attachment(uuid, uuid) to authenticated;
grant execute on function public.tafi_admin_delete_memo(uuid, uuid) to authenticated;

-- Phone apps: memos, newest first (no file contents).
create or replace function public.app_list_memos(p_limit integer default 50)
returns table (
  memo_id uuid,
  subject text,
  body text,
  attachment_name text,
  attachment_content_type text,
  attachment_size_bytes integer,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.current_app_user(array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner']::public.app_role[]);
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'Memo page size must be between 1 and 200';
  end if;

  return query
  select memo.id, memo.subject, memo.body, memo.attachment_name, memo.attachment_content_type,
    octet_length(memo.attachment_data), memo.created_at
  from public.tafi_memo as memo
  order by memo.created_at desc
  limit p_limit;
end;
$$;

-- Phone apps: the file of one memo.
create or replace function public.app_get_memo_attachment(p_memo_id uuid)
returns table (file_name text, content_type text, file_base64 text)
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '60s'
as $$
begin
  perform private.current_app_user(array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner']::public.app_role[]);

  return query
  select memo.attachment_name, memo.attachment_content_type, encode(memo.attachment_data, 'base64')
  from public.tafi_memo as memo
  where memo.id = p_memo_id and memo.attachment_data is not null;

  if not found then
    raise exception 'This memo has no file' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.app_list_memos(integer) from public, anon;
grant execute on function public.app_list_memos(integer) to authenticated;
revoke all on function public.app_get_memo_attachment(uuid) from public, anon;
grant execute on function public.app_get_memo_attachment(uuid) to authenticated;

-- A new memo is pushed to every active Branch Admin, Store Manager and Employee account.
create or replace function private.push_on_memo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_users uuid[];
  v_chunk integer := 50;
  v_index integer := 1;
  v_body text;
begin
  select coalesce(array_agg(auth_user_id), '{}') into v_users
  from public.app_user
  where is_active and auth_user_id is not null
    and role in ('branch_admin', 'store_manager', 'employee');

  v_body := left(regexp_replace(btrim(new.subject), '\s+', ' ', 'g'), 140);

  -- The send-push function takes up to 200 phones per call, so send in groups of accounts.
  while v_index <= coalesce(cardinality(v_users), 0) loop
    perform private.push_send(v_users[v_index:v_index + v_chunk - 1], 'New memo from TAFI', v_body, 'memo-' || new.id);
    v_index := v_index + v_chunk;
  end loop;
  return null;
exception when others then
  raise warning 'Memo notifications were not sent: %', sqlerrm;
  return null;
end;
$$;

revoke all on function private.push_on_memo() from public, anon, authenticated;

drop trigger if exists tafi_memo_push on public.tafi_memo;
create trigger tafi_memo_push
  after insert on public.tafi_memo
  for each row execute function private.push_on_memo();

-- Open phone screens reload when memos change (see 20261218270000_live_updates).
drop trigger if exists tafi_memo_live_update on public.tafi_memo;
create trigger tafi_memo_live_update
  after insert or update or delete on public.tafi_memo
  for each statement execute function private.broadcast_table_change();
