-- AI order slip reader. Every order slip photo a Branch Admin saves is sent to Claude, which reads
-- each slip in the picture: OS no., table, every menu line with its quantity and amount, the
-- written total and the cash / change note. The database then checks the math and flags problems
-- (total does not match the items, wrong change, missing OS no., same OS no. twice, unclear
-- writing) for the TAFI Admin and the Accountant.
--
-- How it runs: the upload trigger queues the photo and posts it to the Claude Messages API through
-- pg_net. A pg_cron job every minute collects the answers, retries failures (3 tries) and sends any
-- photos still waiting. The API key lives only in Supabase Vault as 'anthropic_api_key'; until it
-- is there, photos simply wait in the queue.

create table if not exists public.branch_order_slip_reading (
  photo_id uuid primary key references public.branch_order_slip_photo(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'reading', 'done', 'failed')),
  request_id bigint,
  attempts integer not null default 0,
  queued_at timestamptz not null default now(),
  sent_at timestamptz,
  read_at timestamptz,
  slips jsonb not null default '[]'::jsonb,
  photo_note text,
  model text,
  input_tokens integer,
  output_tokens integer,
  error text,
  updated_at timestamptz not null default now()
);
create index if not exists branch_order_slip_reading_status_idx on public.branch_order_slip_reading (status, queued_at);
alter table public.branch_order_slip_reading enable row level security;
revoke all on public.branch_order_slip_reading from anon, authenticated;

-- What the AI must return (structured output, so the answer always parses).
create or replace function private.order_slip_schema()
returns jsonb
language sql immutable set search_path to ''
as $$
  select '{
    "type": "object",
    "additionalProperties": false,
    "required": ["photo_note", "slips"],
    "properties": {
      "photo_note": {"type": "string"},
      "slips": {
        "type": "array",
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["slip_no", "table_no", "order_type", "items", "written_total", "cash_received", "change_given", "legibility", "note"],
          "properties": {
            "slip_no": {"type": "string"},
            "table_no": {"type": "string"},
            "order_type": {"type": "string", "enum": ["dine_in", "take_out", "unknown"]},
            "items": {
              "type": "array",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": ["name", "qty", "amount"],
                "properties": {
                  "name": {"type": "string"},
                  "qty": {"type": "number"},
                  "amount": {"type": "number"}
                }
              }
            },
            "written_total": {"anyOf": [{"type": "number"}, {"type": "null"}]},
            "cash_received": {"anyOf": [{"type": "number"}, {"type": "null"}]},
            "change_given": {"anyOf": [{"type": "number"}, {"type": "null"}]},
            "legibility": {"type": "string", "enum": ["clear", "partly_unclear", "unreadable"]},
            "note": {"type": "string"}
          }
        }
      }
    }
  }'::jsonb;
$$;

create or replace function private.order_slip_prompt()
returns text
language sql immutable set search_path to ''
as $p$
  select $t$You read photos of paper order slips (OS) from Tuna Republik restaurants in the Philippines. A photo can show one slip or several; return one entry per slip you can see, in reading order. If the photo shows no order slip, return an empty slips list and say what the photo shows in photo_note.

A slip has a printed header with the branch name, then "No." followed by a printed or stamped order slip number (for example "Butuan 094655" means slip_no "094655"; keep the digits only, with leading zeros). Near it are handwritten "#" (table number), "Dine in" and "Take out" boxes; a number or check in one of them tells the order type.

The printed menu lines are: PANGA; BELLY / POMPANO; KINILAW; TINOLA / POMPANO / SINIGANG; BAGAYBAY / ADOBO; SISIG / NUGGETS; DYNAMITE; SASHIMI / PAKSIW; TUNA PANCIT; BICOL EXPRESS; CRISPY BUNTOT; TUNA MUSHROOM STEAK; SWEET & SOUR TUNA; TUNA WITH BROCCOLI / KEBAB; TUNA-TO-GO SISIG / BAGAYBAY; TUNA-TO-GO DYNAMITE / NUGGETS; TUNA-TO-GO BICOL EXPRESS; TUNA-TO-GO MUSHROOM / SWEET & SOUR; RICE; COKE / SPRITE; ROYAL; M WATER; OTHERS. Staff write the quantity in the column left of the item and the peso amount (the line total) on the right. Only lines with handwriting were ordered; skip blank lines.

For each ordered line give the printed name (if one choice of a "/" line is circled, ticked or underlined, give only that choice; otherwise the whole printed name), the quantity (1 when only an amount is written) and the amount in pesos. If something is written on the OTHERS line or in the margin as an extra order, add it with the name as written. Give the handwritten TOTAL as written_total, not your own sum. A side note like "500/80" or "500 - 80" is the cash received and the change given. Use null for anything not written.

Read what is written; never invent or correct numbers. When a digit or word is hard to read, give your best reading, set legibility to partly_unclear (or unreadable when you cannot read the slip at all) and explain in note which part is unsure. Keep notes short and in plain English; leave them empty when everything is clear.$t$;
$p$;

-- Adds the computed total and the problems the database can see to each slip the AI returned.
create or replace function private.order_slip_enrich(p_slips jsonb)
returns jsonb
language plpgsql immutable set search_path to ''
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_slip jsonb;
  v_sum numeric;
  v_written numeric;
  v_cash numeric;
  v_change numeric;
  v_issues text[];
begin
  for v_slip in select value from jsonb_array_elements(coalesce(p_slips, '[]'::jsonb)) loop
    select coalesce(sum(nullif(i.value ->> 'amount', '')::numeric), 0) into v_sum
    from jsonb_array_elements(coalesce(v_slip -> 'items', '[]'::jsonb)) as i;
    v_written := nullif(v_slip ->> 'written_total', '')::numeric;
    v_cash := nullif(v_slip ->> 'cash_received', '')::numeric;
    v_change := nullif(v_slip ->> 'change_given', '')::numeric;
    v_issues := '{}';
    if coalesce(btrim(v_slip ->> 'slip_no'), '') = '' then v_issues := array_append(v_issues, 'no_slip_no'); end if;
    if jsonb_array_length(coalesce(v_slip -> 'items', '[]'::jsonb)) = 0 then v_issues := array_append(v_issues, 'no_items'); end if;
    if v_written is null then
      v_issues := array_append(v_issues, 'no_total');
    elsif abs(v_written - v_sum) >= 0.01 then
      v_issues := array_append(v_issues, 'total_mismatch');
    end if;
    if v_cash is not null and v_change is not null and coalesce(v_written, v_sum) > 0
       and abs(v_cash - coalesce(v_written, v_sum) - v_change) >= 0.01 then
      v_issues := array_append(v_issues, 'change_mismatch');
    end if;
    if coalesce(v_slip ->> 'legibility', 'clear') <> 'clear' then v_issues := array_append(v_issues, 'unclear'); end if;
    v_out := v_out || jsonb_build_array(v_slip || jsonb_build_object('computed_total', v_sum, 'issues', to_jsonb(v_issues)));
  end loop;
  return v_out;
end;
$$;

-- Posts one photo to the Claude Messages API. Does nothing until the API key is in the Vault.
create or replace function private.order_slip_send(p_photo_id uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  v_key text;
  v_photo record;
  v_request bigint;
begin
  select s.decrypted_secret into v_key from vault.decrypted_secrets as s where s.name = 'anthropic_api_key';
  if coalesce(v_key, '') = '' then return; end if;

  select p.image_data, p.content_type into v_photo
  from public.branch_order_slip_photo as p
  join public.branch_order_slip_reading as r on r.photo_id = p.id
  where p.id = p_photo_id and r.status = 'queued'
  for update of r skip locked;
  if not found then return; end if;

  v_request := net.http_post(
    url := 'https://api.anthropic.com/v1/messages',
    body := jsonb_build_object(
      'model', 'claude-opus-5-5',
      'max_tokens', 16000,
      'fallbacks', 'default',
      'output_config', jsonb_build_object(
        'effort', 'medium',
        'format', jsonb_build_object('type', 'json_schema', 'schema', private.order_slip_schema())
      ),
      'system', private.order_slip_prompt(),
      'messages', jsonb_build_array(jsonb_build_object(
        'role', 'user',
        'content', jsonb_build_array(
          jsonb_build_object('type', 'image', 'source', jsonb_build_object(
            'type', 'base64',
            'media_type', v_photo.content_type,
            'data', replace(encode(v_photo.image_data, 'base64'), E'\n', '')
          )),
          jsonb_build_object('type', 'text', 'text', 'Read every order slip in this photo.')
        )
      ))
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-api-key', v_key,
      'anthropic-version', '2026-10-21',
      'anthropic-beta', 'server-side-fallback-2026-07-01'
    ),
    timeout_milliseconds := 180000
  );

  update public.branch_order_slip_reading
  set status = 'reading', request_id = v_request, sent_at = now(), attempts = attempts + 1, updated_at = now()
  where photo_id = p_photo_id;
end;
$$;
revoke all on function private.order_slip_send(uuid) from public;

-- A try that failed for a passing reason goes back in the queue, up to 3 tries in all.
create or replace function private.order_slip_retry(p_photo_id uuid, p_error text)
returns void
language sql security definer set search_path to ''
as $$
  update public.branch_order_slip_reading
  set status = case when attempts >= 3 then 'failed' else 'queued' end,
      error = p_error, request_id = null, updated_at = now()
  where photo_id = p_photo_id;
$$;
revoke all on function private.order_slip_retry(uuid, text) from public;

-- Reads the answers pg_net has received and saves the slips.
create or replace function private.order_slip_collect()
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  v_row record;
  v_res record;
  v_body jsonb;
  v_text text;
  v_answer jsonb;
begin
  for v_row in
    select r.photo_id, r.request_id, r.sent_at from public.branch_order_slip_reading as r
    where r.status = 'reading'
    for update skip locked
  loop
    select h.status_code, h.content, h.timed_out, h.error_msg into v_res
    from net._http_response as h where h.id = v_row.request_id;
    if not found then
      if v_row.sent_at < now() - interval '15 minutes' then
        perform private.order_slip_retry(v_row.photo_id, 'The AI service did not answer.');
      end if;
      continue;
    end if;

    if coalesce(v_res.timed_out, false) or v_res.error_msg is not null then
      perform private.order_slip_retry(v_row.photo_id, coalesce(v_res.error_msg, 'The AI service took too long.'));
      continue;
    end if;
    if v_res.status_code in (408, 409, 429, 500, 502, 503, 504, 529) then
      perform private.order_slip_retry(v_row.photo_id, format('The AI service was busy (HTTP %s).', v_res.status_code));
      continue;
    end if;

    begin
      v_body := v_res.content::jsonb;
    exception when others then
      v_body := null;
    end;

    if v_res.status_code <> 200 then
      update public.branch_order_slip_reading
      set status = 'failed', request_id = null, updated_at = now(),
          error = left(coalesce(v_body -> 'error' ->> 'message', format('The AI service refused the request (HTTP %s).', v_res.status_code)), 500)
      where photo_id = v_row.photo_id;
      continue;
    end if;

    if v_body ->> 'stop_reason' = 'refusal' then
      update public.branch_order_slip_reading
      set status = 'failed', request_id = null, updated_at = now(), error = 'The AI declined to read this photo.'
      where photo_id = v_row.photo_id;
      continue;
    end if;

    select string_agg(b.value ->> 'text', '') into v_text
    from jsonb_array_elements(coalesce(v_body -> 'content', '[]'::jsonb)) as b
    where b.value ->> 'type' = 'text';

    begin
      v_answer := v_text::jsonb;
    exception when others then
      v_answer := null;
    end;
    if v_answer is null or jsonb_typeof(v_answer -> 'slips') <> 'array' then
      perform private.order_slip_retry(v_row.photo_id,
        case when v_body ->> 'stop_reason' = 'max_tokens' then 'The AI answer was cut off.' else 'The AI answer could not be read.' end);
      continue;
    end if;

    update public.branch_order_slip_reading
    set status = 'done',
        request_id = null,
        read_at = now(),
        slips = private.order_slip_enrich(v_answer -> 'slips'),
        photo_note = nullif(btrim(v_answer ->> 'photo_note'), ''),
        model = v_body ->> 'model',
        input_tokens = (v_body -> 'usage' ->> 'input_tokens')::integer,
        output_tokens = (v_body -> 'usage' ->> 'output_tokens')::integer,
        error = null,
        updated_at = now()
    where photo_id = v_row.photo_id;
  end loop;
end;
$$;
revoke all on function private.order_slip_collect() from public;

create or replace function private.order_slip_reader_tick()
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  v_photo uuid;
begin
  perform private.order_slip_collect();
  for v_photo in
    select r.photo_id from public.branch_order_slip_reading as r
    where r.status = 'queued'
    order by r.queued_at
    limit 8
  loop
    perform private.order_slip_send(v_photo);
  end loop;
end;
$$;
revoke all on function private.order_slip_reader_tick() from public;

-- New photo: queue it and send it right away.
create or replace function private.order_slip_queue_new_photo()
returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  insert into public.branch_order_slip_reading (photo_id) values (new.id) on conflict do nothing;
  begin
    perform private.order_slip_send(new.id);
  exception when others then
    raise warning 'Order slip was queued but not sent: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function private.order_slip_queue_new_photo() from public;

drop trigger if exists branch_order_slip_photo_read_by_ai on public.branch_order_slip_photo;
create trigger branch_order_slip_photo_read_by_ai
  after insert on public.branch_order_slip_photo
  for each row execute function private.order_slip_queue_new_photo();

drop trigger if exists branch_order_slip_reading_live_update on public.branch_order_slip_reading;
create trigger branch_order_slip_reading_live_update
  after insert or update or delete on public.branch_order_slip_reading
  for each statement execute function private.broadcast_table_change();

-- Photos saved before the reader existed are read too.
insert into public.branch_order_slip_reading (photo_id, queued_at)
select p.id, p.uploaded_at from public.branch_order_slip_photo as p
on conflict do nothing;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'read-order-slips') then
    perform cron.unschedule('read-order-slips');
  end if;
  perform cron.schedule('read-order-slips', '* * * * *', 'select private.order_slip_reader_tick()');
end;
$$;

-- Every slip the AI read for one branch on one day, with its problems. The same OS no. in another
-- slip of the branch (within 90 days) is flagged as 'duplicate'.
create or replace function private.order_slip_lines(p_branch_id uuid, p_slip_date date)
returns table(
  photo_id uuid, uploaded_at timestamptz, slip_index integer, slip jsonb,
  computed_total numeric, written_total numeric, issues text[], duplicate_date date, duplicate_at timestamptz
)
language sql stable security definer set search_path to ''
as $$
  with near as (
    select p.id as photo_id, p.slip_date, p.uploaded_at, (s.ord - 1)::integer as slip_index, s.value as slip,
      nullif(ltrim(regexp_replace(coalesce(s.value ->> 'slip_no', ''), '\D', '', 'g'), '0'), '') as slip_key
    from public.branch_order_slip_photo as p
    join public.branch_order_slip_reading as r on r.photo_id = p.id and r.status = 'done'
    cross join lateral jsonb_array_elements(r.slips) with ordinality as s(value, ord)
    where p.branch_id = p_branch_id and p.slip_date between p_slip_date - 90 and p_slip_date + 90
  )
  select a.photo_id, a.uploaded_at, a.slip_index, a.slip,
    nullif(a.slip ->> 'computed_total', '')::numeric,
    nullif(a.slip ->> 'written_total', '')::numeric,
    array(select jsonb_array_elements_text(coalesce(a.slip -> 'issues', '[]'::jsonb)))
      || case when d.slip_date is not null then array['duplicate'] else '{}'::text[] end,
    d.slip_date, d.uploaded_at
  from near as a
  left join lateral (
    select o.slip_date, o.uploaded_at from near as o
    where a.slip_key is not null and o.slip_key = a.slip_key
      and (o.photo_id, o.slip_index) <> (a.photo_id, a.slip_index)
    order by o.uploaded_at
    limit 1
  ) as d on true
  where a.slip_date = p_slip_date
  order by a.uploaded_at, a.photo_id, a.slip_index;
$$;
revoke all on function private.order_slip_lines(uuid, date) from public;

-- Branch cards now carry the AI totals: slips read, their total, recorded CRJ sales and problems.
drop function if exists public.office_list_order_slip_branches(uuid, date);
create function public.office_list_order_slip_branches(p_session_token uuid, p_slip_date date)
returns table(
  branch_id uuid, branch_name text, photo_count integer, last_uploaded_at timestamptz,
  waiting_count integer, failed_count integer, slip_count integer, slip_total numeric,
  issue_count integer, recorded_sales numeric
)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  if p_slip_date is null then raise exception 'Select a date'; end if;
  return query
  select b.id, b.name, coalesce(ph.photos, 0), ph.last_at,
    coalesce(ph.waiting, 0), coalesce(ph.failed, 0),
    coalesce(ln.slips, 0), ln.total, coalesce(ln.issues, 0),
    (select sum(c.gross_sales) from public.cash_receipts_journal as c where c.branch_id = b.id and c.date = p_slip_date)
  from public.branch as b
  left join lateral (
    select count(*)::integer as photos, max(p.uploaded_at) as last_at,
      count(*) filter (where r.status in ('queued', 'reading'))::integer as waiting,
      count(*) filter (where r.status = 'failed')::integer as failed
    from public.branch_order_slip_photo as p
    left join public.branch_order_slip_reading as r on r.photo_id = p.id
    where p.branch_id = b.id and p.slip_date = p_slip_date
  ) as ph on true
  left join lateral (
    select count(*)::integer as slips, sum(coalesce(l.written_total, l.computed_total)) as total,
      count(*) filter (where cardinality(l.issues) > 0)::integer as issues
    from private.order_slip_lines(b.id, p_slip_date) as l
  ) as ln on ph.photos > 0
  where b.name <> 'TAFI - HO'
  order by b.name;
end;
$$;

drop function if exists public.office_list_order_slips(uuid, uuid, date);
create function public.office_list_order_slips(p_session_token uuid, p_branch_id uuid, p_slip_date date)
returns table(
  photo_id uuid, slip_date date, file_name text, uploaded_at timestamptz, uploaded_by text, thumb_base64 text,
  reading_status text, reading_error text, photo_note text, slip_count integer
)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  return query
  select p.id, p.slip_date, p.file_name, p.uploaded_at, ba.name::text,
    replace(encode(p.thumb_data, 'base64'), E'\n', ''),
    coalesce(r.status, 'queued'), r.error, r.photo_note,
    coalesce(jsonb_array_length(r.slips), 0)
  from public.branch_order_slip_photo as p
  left join public.branch_admin as ba on ba.id = p.uploaded_by_branch_admin_id
  left join public.branch_order_slip_reading as r on r.photo_id = p.id
  where p.branch_id = p_branch_id and p.slip_date = p_slip_date
  order by p.uploaded_at, p.id;
end;
$$;

create or replace function public.office_list_order_slip_readings(p_session_token uuid, p_branch_id uuid, p_slip_date date)
returns table(
  photo_id uuid, uploaded_at timestamptz, slip_index integer, slip_no text, table_no text, order_type text,
  items jsonb, written_total numeric, computed_total numeric, cash_received numeric, change_given numeric,
  legibility text, note text, issues text[], duplicate_date date, duplicate_at timestamptz
)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  return query
  select l.photo_id, l.uploaded_at, l.slip_index,
    nullif(btrim(l.slip ->> 'slip_no'), ''), nullif(btrim(l.slip ->> 'table_no'), ''), l.slip ->> 'order_type',
    coalesce(l.slip -> 'items', '[]'::jsonb), l.written_total, l.computed_total,
    nullif(l.slip ->> 'cash_received', '')::numeric, nullif(l.slip ->> 'change_given', '')::numeric,
    l.slip ->> 'legibility', nullif(btrim(l.slip ->> 'note'), ''), l.issues, l.duplicate_date, l.duplicate_at
  from private.order_slip_lines(p_branch_id, p_slip_date) as l;
end;
$$;

-- Read a photo again (after a failure, or when the reading looks wrong).
create or replace function public.office_reread_order_slip(p_session_token uuid, p_photo_id uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  if not exists (select 1 from public.branch_order_slip_photo as p where p.id = p_photo_id) then
    raise exception 'Order slip photo was not found';
  end if;
  insert into public.branch_order_slip_reading as r (photo_id) values (p_photo_id)
  on conflict (photo_id) do update
  set status = 'queued', attempts = 0, request_id = null, error = null, queued_at = now(), updated_at = now()
  where r.status <> 'reading';
  perform private.order_slip_send(p_photo_id);
end;
$$;

-- Whether the API key is set, so the page can say why photos are waiting.
create or replace function public.office_order_slip_reader_ready(p_session_token uuid)
returns boolean
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  return exists (select 1 from vault.decrypted_secrets as s where s.name = 'anthropic_api_key' and coalesce(s.decrypted_secret, '') <> '');
end;
$$;

revoke all on function public.office_list_order_slip_branches(uuid, date) from public;
revoke all on function public.office_list_order_slips(uuid, uuid, date) from public;
revoke all on function public.office_list_order_slip_readings(uuid, uuid, date) from public;
revoke all on function public.office_reread_order_slip(uuid, uuid) from public;
revoke all on function public.office_order_slip_reader_ready(uuid) from public;
grant execute on function public.office_list_order_slip_branches(uuid, date) to authenticated;
grant execute on function public.office_list_order_slips(uuid, uuid, date) to authenticated;
grant execute on function public.office_list_order_slip_readings(uuid, uuid, date) to authenticated;
grant execute on function public.office_reread_order_slip(uuid, uuid) to authenticated;
grant execute on function public.office_order_slip_reader_ready(uuid) to authenticated;
