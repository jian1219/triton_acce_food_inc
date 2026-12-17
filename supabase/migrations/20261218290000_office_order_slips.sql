-- TAFI Admin and Accountant can review every branch's daily order slip photos (read only).

create or replace function private.assert_office_session(p_session_token uuid)
returns void
language plpgsql stable security definer set search_path to ''
as $$
begin
  if not exists (select 1 from public.tafi_admin_session as s where s.session_token = p_session_token and s.expires_at > now())
     and not exists (select 1 from public.accountant_session as s where s.session_token = p_session_token and s.expires_at > now()) then
    raise exception 'TAFI Admin or Accountant session is invalid or expired' using errcode = '28000';
  end if;
end;
$$;
revoke all on function private.assert_office_session(uuid) from public;

-- Every branch (except head office) with how many slip photos it saved on one day.
create or replace function public.office_list_order_slip_branches(p_session_token uuid, p_slip_date date)
returns table(branch_id uuid, branch_name text, photo_count integer, last_uploaded_at timestamptz)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  if p_slip_date is null then raise exception 'Select a date'; end if;
  return query
  select b.id, b.name, count(p.id)::integer, max(p.uploaded_at)
  from public.branch as b
  left join public.branch_order_slip_photo as p on p.branch_id = b.id and p.slip_date = p_slip_date
  where b.name <> 'TAFI - HO'
  group by b.id, b.name
  order by b.name;
end;
$$;

-- Days one branch saved slips, newest first.
create or replace function public.office_list_order_slip_dates(p_session_token uuid, p_branch_id uuid, p_limit integer default 120)
returns table(slip_date date, photo_count integer)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  return query
  select p.slip_date, count(*)::integer
  from public.branch_order_slip_photo as p
  where p.branch_id = p_branch_id
  group by p.slip_date
  order by p.slip_date desc
  limit least(greatest(coalesce(p_limit, 120), 1), 366);
end;
$$;

create or replace function public.office_list_order_slips(p_session_token uuid, p_branch_id uuid, p_slip_date date)
returns table(photo_id uuid, slip_date date, file_name text, uploaded_at timestamptz, uploaded_by text, thumb_base64 text)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  return query
  select p.id, p.slip_date, p.file_name, p.uploaded_at, ba.name::text,
    replace(encode(p.thumb_data, 'base64'), E'\n', '')
  from public.branch_order_slip_photo as p
  left join public.branch_admin as ba on ba.id = p.uploaded_by_branch_admin_id
  where p.branch_id = p_branch_id and p.slip_date = p_slip_date
  order by p.uploaded_at, p.id;
end;
$$;

create or replace function public.office_get_order_slip(p_session_token uuid, p_photo_id uuid)
returns table(photo_id uuid, branch_id uuid, slip_date date, file_name text, content_type text, file_base64 text)
language plpgsql stable security definer set search_path to ''
as $$
begin
  perform private.assert_office_session(p_session_token);
  return query
  select p.id, p.branch_id, p.slip_date, p.file_name, p.content_type, replace(encode(p.image_data, 'base64'), E'\n', '')
  from public.branch_order_slip_photo as p
  where p.id = p_photo_id;
  if not found then raise exception 'Order slip photo was not found'; end if;
end;
$$;

revoke all on function public.office_list_order_slip_branches(uuid, date) from public;
revoke all on function public.office_list_order_slip_dates(uuid, uuid, integer) from public;
revoke all on function public.office_list_order_slips(uuid, uuid, date) from public;
revoke all on function public.office_get_order_slip(uuid, uuid) from public;
grant execute on function public.office_list_order_slip_branches(uuid, date) to authenticated;
grant execute on function public.office_list_order_slip_dates(uuid, uuid, integer) to authenticated;
grant execute on function public.office_list_order_slips(uuid, uuid, date) to authenticated;
grant execute on function public.office_get_order_slip(uuid, uuid) to authenticated;
