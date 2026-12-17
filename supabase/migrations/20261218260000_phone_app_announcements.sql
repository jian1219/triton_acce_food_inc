-- Announcements in the phone apps (Branch Admin, Store Manager, Employee), with a phone
-- notification when one is published.
--
-- TAFI Admin already posts to tafi_connect_announcement (text and/or a file, with a publish time).
-- The phone apps read them through app_list_announcements / app_get_announcement_attachment, signed
-- in with Supabase Auth. Each announcement is pushed once, when its publish time arrives: right away
-- for "publish now", or by a one-minute pg_cron job for scheduled ones. push_sent_at records it.

alter table public.tafi_connect_announcement add column if not exists push_sent_at timestamptz;

-- Announcements posted before this change are not pushed now.
update public.tafi_connect_announcement set push_sent_at = now() where push_sent_at is null;

create index if not exists tafi_connect_announcement_push_due_idx
  on public.tafi_connect_announcement (publish_at)
  where push_sent_at is null;

-- Published announcements, newest first (no file contents).
create or replace function public.app_list_announcements(p_limit integer default 30)
returns table (
  announcement_id uuid,
  body text,
  attachment_name text,
  attachment_content_type text,
  attachment_size_bytes integer,
  publish_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.current_app_user(array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner']::public.app_role[]);
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'Announcement page size must be between 1 and 100';
  end if;

  return query
  select announcement.id, announcement.body, announcement.attachment_name, announcement.attachment_content_type,
    octet_length(announcement.attachment_data), announcement.publish_at
  from public.tafi_connect_announcement as announcement
  where announcement.publish_at <= now()
  order by announcement.publish_at desc, announcement.created_at desc
  limit p_limit;
end;
$$;

-- The attached file of one published announcement.
create or replace function public.app_get_announcement_attachment(p_announcement_id uuid)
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
  select announcement.attachment_name, announcement.attachment_content_type,
    encode(announcement.attachment_data, 'base64')
  from public.tafi_connect_announcement as announcement
  where announcement.id = p_announcement_id
    and announcement.publish_at <= now()
    and announcement.attachment_data is not null;

  if not found then
    raise exception 'This announcement has no file' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.app_list_announcements(integer) from public, anon;
grant execute on function public.app_list_announcements(integer) to authenticated;
revoke all on function public.app_get_announcement_attachment(uuid) from public, anon;
grant execute on function public.app_get_announcement_attachment(uuid) to authenticated;

-- Pushes every announcement whose publish time has come and that was not pushed yet, to every
-- active Branch Admin, Store Manager and Employee account. Returns how many were pushed.
create or replace function private.push_due_announcements()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_announcement record;
  v_users uuid[];
  v_count integer := 0;
  v_body text;
  v_chunk integer := 50;
  v_index integer;
begin
  select coalesce(array_agg(auth_user_id), '{}') into v_users
  from public.app_user
  where is_active and auth_user_id is not null
    and role in ('branch_admin', 'store_manager', 'employee');

  for v_announcement in
    select id, body, attachment_name
    from public.tafi_connect_announcement
    where push_sent_at is null and publish_at <= now()
    order by publish_at
    for update skip locked
  loop
    v_body := coalesce(
      nullif(left(regexp_replace(btrim(coalesce(v_announcement.body, '')), '\s+', ' ', 'g'), 140), ''),
      'Attachment: ' || v_announcement.attachment_name,
      'Open the app to read it.');
    if char_length(btrim(coalesce(v_announcement.body, ''))) > 140 then
      v_body := v_body || '…';
    end if;

    -- The send-push function takes up to 200 phones per call, so send in groups of accounts.
    v_index := 1;
    while v_index <= coalesce(cardinality(v_users), 0) loop
      perform private.push_send(v_users[v_index:v_index + v_chunk - 1], 'TAFI announcement', v_body,
        'announcement-' || v_announcement.id);
      v_index := v_index + v_chunk;
    end loop;

    update public.tafi_connect_announcement set push_sent_at = now() where id = v_announcement.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
exception when others then
  raise warning 'Announcement notifications were not sent: %', sqlerrm;
  return v_count;
end;
$$;

revoke all on function private.push_due_announcements() from public, anon, authenticated;

-- "Publish now" announcements are pushed as soon as they are saved.
create or replace function private.push_on_announcement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.push_sent_at is null and new.publish_at <= now() then
    perform private.push_due_announcements();
  end if;
  return null;
end;
$$;

drop trigger if exists tafi_connect_announcement_push on public.tafi_connect_announcement;
create trigger tafi_connect_announcement_push
  after insert on public.tafi_connect_announcement
  for each row execute function private.push_on_announcement();

-- Scheduled announcements: checked every minute.
create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'push-due-announcements') then
    perform cron.unschedule('push-due-announcements');
  end if;
  perform cron.schedule('push-due-announcements', '* * * * *', 'select private.push_due_announcements()');
end;
$$;
