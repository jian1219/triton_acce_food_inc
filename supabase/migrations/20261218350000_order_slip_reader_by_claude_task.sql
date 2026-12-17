-- Order slips read by a scheduled Claude task (the team's Claude subscription) instead of the paid
-- API. The task calls these two functions with a shared reader secret kept in Supabase Vault as
-- 'slip_reader_secret': one hands out photos that are waiting, the other saves what Claude read.
-- The API path from 20261218340000 stays in place and runs only while 'anthropic_api_key' exists.

create or replace function private.assert_slip_reader(p_secret text)
returns void
language plpgsql stable security definer set search_path to ''
as $$
declare
  v_secret text;
begin
  select s.decrypted_secret into v_secret from vault.decrypted_secrets as s where s.name = 'slip_reader_secret';
  if coalesce(v_secret, '') = '' or p_secret is distinct from v_secret then
    raise exception 'Not allowed' using errcode = '28000';
  end if;
end;
$$;
revoke all on function private.assert_slip_reader(text) from public;

-- Photos waiting to be read (oldest first), with the full image.
create or replace function public.slip_reader_pending(p_secret text, p_limit integer default 10)
returns table(photo_id uuid, branch_name text, slip_date date, uploaded_at timestamptz, content_type text, file_base64 text)
language plpgsql security definer set search_path to ''
as $$
begin
  perform private.assert_slip_reader(p_secret);
  insert into public.branch_order_slip_reading (photo_id, queued_at)
  select p.id, p.uploaded_at from public.branch_order_slip_photo as p
  on conflict do nothing;
  return query
  select p.id, b.name::text, p.slip_date, p.uploaded_at, p.content_type, replace(encode(p.image_data, 'base64'), E'\n', '')
  from public.branch_order_slip_reading as r
  join public.branch_order_slip_photo as p on p.id = r.photo_id
  join public.branch as b on b.id = p.branch_id
  where r.status in ('queued', 'failed')
  order by r.queued_at, p.id
  limit least(greatest(coalesce(p_limit, 10), 1), 25);
end;
$$;

-- Saves one photo's reading: { "photo_note": "...", "slips": [ ... ] } in the order_slip_schema shape.
create or replace function public.slip_reader_save(p_secret text, p_photo_id uuid, p_answer jsonb)
returns integer
language plpgsql security definer set search_path to ''
as $$
declare
  v_slips jsonb;
begin
  perform private.assert_slip_reader(p_secret);
  if jsonb_typeof(p_answer -> 'slips') is distinct from 'array' then
    raise exception 'The answer needs a "slips" list';
  end if;
  v_slips := private.order_slip_enrich(p_answer -> 'slips');
  update public.branch_order_slip_reading
  set status = 'done', request_id = null, read_at = now(), slips = v_slips,
      photo_note = nullif(btrim(p_answer ->> 'photo_note'), ''), model = 'claude-scheduled-task',
      input_tokens = null, output_tokens = null, error = null, attempts = attempts + 1, updated_at = now()
  where photo_id = p_photo_id;
  if not found then raise exception 'Order slip photo was not found'; end if;
  return jsonb_array_length(v_slips);
end;
$$;

-- Marks a photo as not readable (for example, not an order slip at all or too blurry).
create or replace function public.slip_reader_fail(p_secret text, p_photo_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path to ''
as $$
begin
  perform private.assert_slip_reader(p_secret);
  update public.branch_order_slip_reading
  set status = 'failed', error = left(coalesce(nullif(btrim(p_reason), ''), 'Could not be read.'), 500),
      attempts = attempts + 1, updated_at = now()
  where photo_id = p_photo_id;
end;
$$;

-- The office page counts the reader as switched on when either the API key or the task secret exists.
create or replace function public.office_order_slip_reader_ready(p_session_token uuid)
returns boolean
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  return exists (
    select 1 from vault.decrypted_secrets as s
    where s.name in ('anthropic_api_key', 'slip_reader_secret') and coalesce(s.decrypted_secret, '') <> ''
  );
end;
$$;

revoke all on function public.slip_reader_pending(text, integer) from public;
revoke all on function public.slip_reader_save(text, uuid, jsonb) from public;
revoke all on function public.slip_reader_fail(text, uuid, text) from public;
grant execute on function public.slip_reader_pending(text, integer) to anon, authenticated;
grant execute on function public.slip_reader_save(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.slip_reader_fail(text, uuid, text) to anon, authenticated;
