-- Phone face attendance only on the store WiFi (Super Admin > Phone attendance), per branch.
-- A browser cannot read the name of a WiFi network. Phones on one WiFi do share one internet
-- address, which the server sees, so the store WiFi is recognized by that address. Providers change
-- it from time to time: the attendance tablet, which stays in the store, keeps it up to date.

alter table public.phone_face_attendance_setting
  add column if not exists wifi_required boolean not null default false,
  add column if not exists wifi_follow_tablet boolean not null default true;

-- The connections the Super Admin accepted for a branch.
create table if not exists public.branch_store_wifi (
  branch_id uuid not null references public.branch (id) on delete cascade,
  network cidr not null,
  added_by uuid,
  added_at timestamptz not null default now(),
  primary key (branch_id, network)
);
-- The connections seen lately: from the branch's phones, and from its attendance tablet.
create table if not exists public.branch_connection_seen (
  branch_id uuid not null references public.branch (id) on delete cascade,
  source text not null check (source in ('phone', 'tablet')),
  network cidr not null,
  seen_name text not null,
  last_seen_at timestamptz not null default now(),
  primary key (branch_id, source, network, seen_name)
);
alter table public.branch_store_wifi enable row level security;
alter table public.branch_connection_seen enable row level security;
revoke all on public.branch_store_wifi, public.branch_connection_seen from public, anon, authenticated;

-- The internet connection of this request. cf-connecting-ip is written by the server's own gateway,
-- so a phone cannot make it up. IPv6 gives each phone its own address: the first half is the WiFi's.
create or replace function private.request_network()
returns cidr
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  v_ip inet;
begin
  v_ip := nullif(btrim(coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1))), '')::inet;
  if v_ip is null then return null; end if;
  return case when pg_catalog.family(v_ip) = 6
    then pg_catalog.network(pg_catalog.set_masklen(v_ip, 64))
    else pg_catalog.network(pg_catalog.set_masklen(v_ip, 32)) end;
exception when others then
  return null;
end;
$$;

create or replace function private.store_wifi_networks(p_branch_id uuid)
returns table (network cidr, from_tablet boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select w.network, false from public.branch_store_wifi w where w.branch_id = p_branch_id
  union all
  -- The tablet's connection counts for 7 days, so phones still work on days the tablet is not used.
  select s.network, true from public.branch_connection_seen s
  where s.branch_id = p_branch_id and s.source = 'tablet' and s.last_seen_at > now() - interval '7 days'
    and coalesce((select t.wifi_follow_tablet from public.phone_face_attendance_setting t where t.branch_id = p_branch_id), true);
$$;

create or replace function private.on_store_wifi(p_branch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.store_wifi_networks(p_branch_id) n where n.network = private.request_network());
$$;

-- Written at most every 5 minutes for the same connection.
create or replace function private.note_store_connection(p_branch_id uuid, p_source text, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_network cidr := private.request_network();
begin
  if v_network is null or p_branch_id is null then return; end if;
  if exists (select 1 from public.branch_connection_seen s where s.branch_id = p_branch_id and s.source = p_source
    and s.network = v_network and s.seen_name = p_name and s.last_seen_at > now() - interval '5 minutes') then
    return;
  end if;
  insert into public.branch_connection_seen (branch_id, source, network, seen_name)
  values (p_branch_id, p_source, v_network, p_name)
  on conflict (branch_id, source, network, seen_name) do update set last_seen_at = now();
  delete from public.branch_connection_seen s where s.branch_id = p_branch_id and s.last_seen_at < now() - interval '30 days';
end;
$$;

-- The attendance tablet page reports that it is open; its connection is the store's.
create or replace function private.tablet_presence_connection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.note_store_connection(new.branch_id, 'tablet', 'Attendance tablet');
  return new;
end;
$$;
drop trigger if exists tablet_presence_connection on public.branch_facial_tablet_presence;
create trigger tablet_presence_connection after insert or update on public.branch_facial_tablet_presence
  for each row execute function private.tablet_presence_connection();

create or replace function public.sa_list_store_wifi()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_here cidr := private.request_network();
begin
  perform private.require_super_admin();
  return jsonb_build_object('here', v_here, 'branches', coalesce((
    select jsonb_agg(jsonb_build_object(
      'branch_id', b.id,
      'required', coalesce(s.wifi_required, false),
      'follow_tablet', coalesce(s.wifi_follow_tablet, true),
      'accepted', coalesce((select jsonb_agg(jsonb_build_object('network', w.network, 'added_at', w.added_at) order by w.added_at)
        from public.branch_store_wifi w where w.branch_id = b.id), '[]'::jsonb),
      'tablet', (select jsonb_build_object('network', c.network, 'last_seen_at', c.last_seen_at)
        from public.branch_connection_seen c where c.branch_id = b.id and c.source = 'tablet' and c.last_seen_at > now() - interval '7 days'
        order by c.last_seen_at desc limit 1),
      'phones', coalesce((select jsonb_agg(to_jsonb(p) order by p.last_seen_at desc) from (
        select c.network, max(c.last_seen_at) as last_seen_at, array_agg(c.seen_name order by c.last_seen_at desc) as names,
          exists (select 1 from private.store_wifi_networks(b.id) n where n.network = c.network) as accepted
        from public.branch_connection_seen c
        where c.branch_id = b.id and c.source = 'phone' and c.last_seen_at > now() - interval '7 days'
        group by c.network order by 2 desc limit 12) p), '[]'::jsonb)
    )) from public.branch b left join public.phone_face_attendance_setting s on s.branch_id = b.id), '[]'::jsonb));
end;
$$;

create or replace function private.require_known_store_wifi(p_branch_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.phone_face_attendance_setting s where s.branch_id = p_branch_id and s.wifi_required)
     and not exists (select 1 from private.store_wifi_networks(p_branch_id)) then
    raise exception 'No store WiFi is known for this branch, so nobody could time in by phone. Add the store WiFi first, or turn off Store WiFi only.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.sa_save_store_wifi_rule(p_branch_id uuid, p_required boolean, p_follow_tablet boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch text;
begin
  perform private.require_super_admin();
  select b.name::text into v_branch from public.branch b where b.id = p_branch_id;
  if v_branch is null then raise exception 'Branch not found' using errcode = '22023'; end if;
  insert into public.phone_face_attendance_setting (branch_id, wifi_required, wifi_follow_tablet, updated_by, updated_at)
  values (p_branch_id, coalesce(p_required, false), coalesce(p_follow_tablet, true), auth.uid(), now())
  on conflict (branch_id) do update set wifi_required = excluded.wifi_required,
    wifi_follow_tablet = excluded.wifi_follow_tablet, updated_by = excluded.updated_by, updated_at = now();
  perform private.require_known_store_wifi(p_branch_id);
  perform private.audit('store_wifi_rule_set', p_branch_id, v_branch,
    jsonb_build_object('required', coalesce(p_required, false), 'follow_tablet', coalesce(p_follow_tablet, true)));
end;
$$;

-- p_network null = the connection this Super Admin is on now.
create or replace function public.sa_set_store_wifi(p_branch_id uuid, p_network text, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch text;
  v_network cidr;
begin
  perform private.require_super_admin();
  select b.name::text into v_branch from public.branch b where b.id = p_branch_id;
  if v_branch is null then raise exception 'Branch not found' using errcode = '22023'; end if;
  v_network := coalesce(p_network::cidr, private.request_network());
  if v_network is null then
    raise exception 'The internet connection of this device could not be read. Try again.' using errcode = '22023';
  end if;
  if pg_catalog.masklen(v_network) < (case when pg_catalog.family(v_network) = 6 then 64 else 32 end) then
    raise exception 'Choose one connection from the list' using errcode = '22023';
  end if;
  if p_accept then
    insert into public.branch_store_wifi (branch_id, network, added_by) values (p_branch_id, v_network, auth.uid())
    on conflict do nothing;
  else
    delete from public.branch_store_wifi w where w.branch_id = p_branch_id and w.network = v_network;
    perform private.require_known_store_wifi(p_branch_id);
  end if;
  perform private.audit(case when p_accept then 'store_wifi_added' else 'store_wifi_removed' end, p_branch_id, v_branch,
    jsonb_build_object('network', v_network));
end;
$$;

revoke all on function private.request_network(), private.store_wifi_networks(uuid), private.on_store_wifi(uuid),
  private.note_store_connection(uuid, text, text), private.tablet_presence_connection(), private.require_known_store_wifi(uuid) from public, anon, authenticated;
revoke all on function public.sa_list_store_wifi(), public.sa_save_store_wifi_rule(uuid, boolean, boolean),
  public.sa_set_store_wifi(uuid, text, boolean) from public, anon;
grant execute on function public.sa_list_store_wifi(), public.sa_save_store_wifi_rule(uuid, boolean, boolean),
  public.sa_set_store_wifi(uuid, text, boolean) to authenticated;

-- The phone card and the scan, unchanged except for the store WiFi check.
CREATE OR REPLACE FUNCTION public.phone_face_attendance_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_employee public.employee := private.phone_attendance_employee();
  v_setting public.phone_face_attendance_setting;
  v_today date := timezone('Asia/Manila', now())::date;
  v_now time := timezone('Asia/Manila', now())::time;
  v_state public.branch_facial_attendance_scan_state;
  v_day_status text;
  v_on_wifi boolean;
begin
  select a.status into v_day_status from public.employee_attendance a
  where a.employee_id = v_employee.id and a.attendance_date = v_today;
  select * into v_setting from public.phone_face_attendance_setting s where s.branch_id = v_employee.branch_id;
  select * into v_state from public.branch_facial_attendance_scan_state st
  where st.branch_id = v_employee.branch_id and st.employee_id = v_employee.id and st.attendance_date = v_today;
  v_on_wifi := private.on_store_wifi(v_employee.branch_id);
  -- Kept so the Super Admin can see which connections the branch's phones use, and pick the store's.
  if coalesce(v_setting.enabled, false) then
    perform private.note_store_connection(v_employee.branch_id, 'phone', v_employee.name::text);
  end if;
  return jsonb_build_object(
    'wifi_required', coalesce(v_setting.wifi_required, false),
    'on_store_wifi', v_on_wifi,
    'enabled', coalesce(v_setting.enabled, false),
    'open_now', coalesce(v_setting.enabled, false) and v_now between v_setting.start_time and v_setting.end_time,
    'start_time', v_setting.start_time,
    'end_time', v_setting.end_time,
    'branch_name', (select b.name from public.branch b where b.id = v_employee.branch_id),
    'employee_code', v_employee.employee_code,
    'employee_name', v_employee.name,
    'day_status', v_day_status,
    'enrolled', exists (select 1 from public.branch_employee_face_template t
      where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id),
    'next', case
      when v_state.is_invalid then 'INVALID'
      when v_state.next_punch_number is null and coalesce(v_day_status, 'not_marked') <> 'not_marked' then 'COMPLETE'
      when v_state.next_punch_number is null then 'IN_SHIFT_1'
      when v_state.next_punch_number = 1 then 'IN_SHIFT_1'
      when v_state.next_punch_number = 2 then 'OUT_SHIFT_1'
      when v_state.next_punch_number = 3 then 'IN_SHIFT_2'
      when v_state.next_punch_number = 4 then 'OUT_SHIFT_2'
      else 'COMPLETE' end,
    'punches', coalesce((
      select jsonb_agg(jsonb_build_object('punch_number', p.punch_number, 'punch_type', p.punch_type,
        'shift_block', p.shift_block, 'recorded_at', p.recorded_at, 'source', p.source) order by p.punch_number)
      from public.branch_facial_attendance_punch p
      where p.branch_id = v_employee.branch_id and p.employee_id = v_employee.id and p.attendance_date = v_today), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.phone_face_attendance_punch(p_embedding jsonb, p_photo_base64 text, p_retry boolean DEFAULT false, p_identify boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_employee public.employee := private.phone_attendance_employee();
  v_setting public.phone_face_attendance_setting;
  v_today date := timezone('Asia/Manila', now())::date;
  v_now time := timezone('Asia/Manila', now())::time;
  v_own double precision;
  v_other double precision;
  v_ids uuid[];
  v_sims double precision[];
  v_target public.employee; -- whose attendance is recorded
  v_ok boolean;
  v_image bytea;
  v_admin_id uuid;
  v_mode text;
  v_result text;
  v_punch_id bigint;
begin
  select * into v_setting from public.phone_face_attendance_setting s where s.branch_id = v_employee.branch_id;
  if not coalesce(v_setting.enabled, false) then
    raise exception 'Phone face attendance is turned off for your branch. Use the attendance tablet.' using errcode = '42501';
  end if;
  if v_now < v_setting.start_time or v_now > v_setting.end_time then
    raise exception 'Phone face attendance works from % to % only.',
      to_char(v_setting.start_time, 'FMHH12:MI AM'), to_char(v_setting.end_time, 'FMHH12:MI AM') using errcode = '42501';
  end if;

  if v_setting.wifi_required and not private.on_store_wifi(v_employee.branch_id) then
    raise exception 'Connect this phone to the store WiFi first, then try again. Mobile data must be off.' using errcode = '42501';
  end if;

  if jsonb_typeof(p_embedding) is distinct from 'array' or jsonb_array_length(p_embedding) <> 128
     or exists (select 1 from jsonb_array_elements(p_embedding) as el(v) where jsonb_typeof(el.v) <> 'number') then
    raise exception 'A valid face reading is required' using errcode = '22023';
  end if;

  begin
    v_image := decode(regexp_replace(coalesce(p_photo_base64, ''), '^data:image/[a-z]+;base64,', ''), 'base64');
  exception when others then
    raise exception 'The photo is not a valid image' using errcode = '22023';
  end;
  if length(v_image) < 500 or length(v_image) > 200000 or substring(v_image from 1 for 3) <> '\xffd8ff'::bytea then
    raise exception 'The photo must be a JPEG between 0.5 KB and 200 KB' using errcode = '22023';
  end if;

  if p_identify then
    -- Like Check face and the attendance tablet: the face is compared with every active employee
    -- of the branch (enrolled looks and learned look), and the closest one is recorded when they
    -- are at least 45% similar and 8 points ahead of the next closest person.
    select array_agg(x.employee_id order by x.s desc), array_agg(x.s order by x.s desc) into v_ids, v_sims
    from (
      select f.employee_id, max(private.face_cosine(p_embedding, f.embedding)) as s
      from (
        select t.employee_id, t.embedding from public.branch_employee_face_template t
        join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id and e.employment_status = 'active'
        where t.branch_id = v_employee.branch_id
        union all
        select l.employee_id, l.embedding from public.branch_employee_face_learned l
        join public.employee e on e.id = l.employee_id and e.branch_id = l.branch_id and e.employment_status = 'active'
        where l.branch_id = v_employee.branch_id
          and exists (select 1 from public.branch_employee_face_template t where t.employee_id = l.employee_id and t.branch_id = l.branch_id)
      ) f
      where jsonb_array_length(f.embedding) = 128
      group by f.employee_id
    ) x;
    if v_ids is null then
      raise exception 'No faces are enrolled in your branch yet. Ask your manager to enroll them.' using errcode = '22023';
    end if;
    v_own := v_sims[1];
    v_other := v_sims[2];
    v_ok := v_own >= 0.45 and (v_other is null or v_own - v_other >= 0.08);
    if v_ok then
      select * into v_target from public.employee e where e.id = v_ids[1];
    end if;
  else
    -- Apps opened before this change: the face must be the signed-in person's.
    if not exists (select 1 from public.branch_employee_face_template t
      where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id) then
      raise exception 'Your face is not enrolled yet. Ask your manager to enroll it on the attendance tablet.' using errcode = '22023';
    end if;
    select max(private.face_cosine(p_embedding, f.embedding)) into v_own
    from (
      select t.embedding from public.branch_employee_face_template t
      where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id
      union all
      select l.embedding from public.branch_employee_face_learned l
      where l.employee_id = v_employee.id and l.branch_id = v_employee.branch_id
    ) f
    where jsonb_array_length(f.embedding) = 128;
    select max(private.face_cosine(p_embedding, t.embedding)) into v_other
    from public.branch_employee_face_template t
    join public.employee e on e.id = t.employee_id and e.employment_status = 'active'
    where t.branch_id = v_employee.branch_id and t.employee_id <> v_employee.id
      and jsonb_array_length(t.embedding) = 128;
    v_ok := v_own is not null and v_own >= 0.45 and (v_other is null or v_own - v_other >= 0.05);
    if v_ok then v_target := v_employee; end if;
  end if;

  -- Every check is kept (scores only, no picture): employee_id is the signed-in person,
  -- matched_employee_id who was recorded, own/other the closest and next closest scores.
  insert into public.phone_face_attendance_attempt
    (employee_id, branch_id, own_similarity, other_similarity, matched, matched_employee_id)
  values (v_employee.id, v_employee.branch_id, v_own, v_other, coalesce(v_ok, false), v_target.id);
  -- No match is an answer, not an error: the phone keeps scanning and tries again.
  if not coalesce(v_ok, false) then
    if not p_retry then
      raise exception 'Your face did not match. Face the camera in good light, remove the mask or cap, and try again.' using errcode = '22023';
    end if;
    return jsonb_build_object('result', 'no_match',
      'similarity', round(coalesce(v_own, 0)::numeric, 4),
      'other_similarity', round(coalesce(v_other, 0)::numeric, 4),
      'needed', 0.45);
  end if;

  -- Punches are recorded under the branch's attendance login, like the tablet's.
  select ba.id into v_admin_id from public.branch_admin ba
  where ba.branch_id = v_employee.branch_id order by ba.created_at limit 1;
  if v_admin_id is null then
    raise exception 'Your branch has no attendance login yet. Ask the Super Admin.' using errcode = '22023';
  end if;

  -- Today must be in facial mode; set it when nobody chose a mode yet (as the tablet does).
  select m.mode into v_mode from public.branch_attendance_input_mode m
  where m.branch_id = v_employee.branch_id and m.attendance_date = v_today;
  if v_mode is null then
    insert into public.branch_attendance_input_mode (branch_id, attendance_date, mode, updated_by_branch_admin_id, updated_at)
    values (v_employee.branch_id, v_today, 'facial', v_admin_id, now())
    on conflict (branch_id, attendance_date) do nothing;
  elsif v_mode <> 'facial' then
    raise exception 'Today''s attendance is being entered by hand at your branch. Ask your Branch Admin.' using errcode = '22023';
  end if;

  v_result := private.facial_mark_attendance(v_employee.branch_id, v_admin_id, v_today, v_target.employee_code);

  if v_result not in ('already_recorded', 'invalid') then
    select p.id into v_punch_id from public.branch_facial_attendance_punch p
    where p.branch_id = v_employee.branch_id and p.employee_id = v_target.id and p.attendance_date = v_today
    order by p.punch_number desc limit 1;
    update public.branch_facial_attendance_punch
    set source = 'phone', recorded_by_auth_user_id = auth.uid()
    where id = v_punch_id;
    insert into public.branch_facial_punch_photo (punch_id, branch_id, employee_id, image_data, similarity)
    values (v_punch_id, v_employee.branch_id, v_target.id, v_image, round(v_own::numeric, 4))
    on conflict do nothing;
    perform private.audit('phone_face_attendance', v_target.id, v_target.name::text,
      jsonb_build_object('result', v_result, 'similarity', round(v_own::numeric, 3),
        'phone_of', v_employee.name::text, 'phone_of_employee_id', v_employee.id));
  end if;

  return jsonb_build_object('result', v_result, 'similarity', round(v_own::numeric, 4), 'recorded_at', now(),
    'employee_code', v_target.employee_code, 'employee_name', v_target.name);
end;
$function$;
