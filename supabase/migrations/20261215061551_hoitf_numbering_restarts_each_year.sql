-- HOITF numbers restart at 1 every new year (Manila time): the first HOITF of 2027 is 2027-1.
-- A next number set by hand for the current or a later year is still respected, and a number is
-- never reused: the sequence always moves past the highest number already assigned that year.

-- Next HOITF year and sequence, without assigning it.
create function private.hoitf_next_number(p_next_year integer, p_next_sequence bigint)
returns table (hoitf_year integer, hoitf_sequence bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_current_year integer := extract(year from (now() at time zone 'Asia/Manila'))::integer;
  v_year integer := p_next_year;
  v_sequence bigint := p_next_sequence;
begin
  if v_year is null or v_sequence is null or v_year < v_current_year then
    v_year := v_current_year;
    v_sequence := 1;
  end if;

  select greatest(v_sequence, coalesce(max(number.hoitf_sequence), 0) + 1)
  into v_sequence
  from public.tafi_admin_hoitf_numbers as number
  where number.hoitf_year = v_year;

  hoitf_year := v_year;
  hoitf_sequence := v_sequence;
  return next;
end;
$$;

revoke all on function private.hoitf_next_number(integer, bigint) from public, anon, authenticated;

create or replace function public.tafi_admin_allocate_hoitf_number(p_preparation_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing record;
  v_next_year integer;
  v_next_sequence bigint;
begin
  if p_preparation_id is null then
    raise exception 'A stock request preparation is required.';
  end if;

  select number.hoitf_year, number.hoitf_sequence
  into v_existing
  from public.tafi_admin_hoitf_numbers as number
  where number.preparation_id = p_preparation_id;
  if found then
    return format('%s-%s', v_existing.hoitf_year, v_existing.hoitf_sequence);
  end if;

  select numbering.next_year, numbering.next_sequence
  into v_next_year, v_next_sequence
  from public.tafi_admin_hoitf_number_sequence as numbering
  where numbering.singleton
  for update;
  if not found then
    raise exception 'The HOITF number sequence is unavailable.';
  end if;

  select next_number.hoitf_year, next_number.hoitf_sequence
  into v_next_year, v_next_sequence
  from private.hoitf_next_number(v_next_year, v_next_sequence) as next_number;

  if v_next_sequence = 9223372036854775807 then
    raise exception 'The HOITF number sequence is at its maximum. Set a new sequence.';
  end if;

  insert into public.tafi_admin_hoitf_numbers (preparation_id, hoitf_year, hoitf_sequence)
  values (p_preparation_id, v_next_year, v_next_sequence);

  update public.tafi_admin_hoitf_number_sequence as numbering
  set next_year = v_next_year,
      next_sequence = v_next_sequence + 1
  where numbering.singleton;

  return format('%s-%s', v_next_year, v_next_sequence);
end;
$$;

create or replace function public.tafi_admin_get_next_hoitf_number(p_session_token uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next_year integer;
  v_next_sequence bigint;
begin
  if not exists (
    select 1
    from public.tafi_admin_session as admin_session
    where admin_session.session_token = p_session_token
      and admin_session.expires_at > now()
  ) then
    raise exception 'TAFI Admin session is invalid or expired' using errcode = '28000';
  end if;

  select numbering.next_year, numbering.next_sequence
  into v_next_year, v_next_sequence
  from public.tafi_admin_hoitf_number_sequence as numbering
  where numbering.singleton;

  select next_number.hoitf_year, next_number.hoitf_sequence
  into v_next_year, v_next_sequence
  from private.hoitf_next_number(v_next_year, v_next_sequence) as next_number;

  return format('%s-%s', v_next_year, v_next_sequence);
end;
$$;
