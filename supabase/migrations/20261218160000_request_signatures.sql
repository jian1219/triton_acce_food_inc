-- E-signatures on leave and cash advance forms.
-- Each person who files, prepares, certifies, approves or accepts a request signs it in the app.
-- The signature is kept with that step of the request (a copy, so a later change of someone's
-- saved signature never changes a form that was already signed) and printed on the PDF form.
-- People can also save their signature once and reuse it.

create table public.app_user_signature (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  image_data bytea not null,
  updated_at timestamptz not null default now()
);
alter table public.app_user_signature enable row level security;
revoke all on table public.app_user_signature from public, anon, authenticated;

create table public.request_signature (
  request_kind text not null check (request_kind in ('leave', 'cash_advance')),
  request_id uuid not null,
  step text not null,
  signer uuid not null references auth.users(id) on delete cascade,
  signer_name text not null,
  image_data bytea not null,
  signed_at timestamptz not null default now(),
  primary key (request_kind, request_id, step),
  check (
    (request_kind = 'leave' and step in ('applicant', 'prepared', 'certified', 'manager_approved', 'decided'))
    or (request_kind = 'cash_advance' and step in ('applicant', 'prepared', 'approved'))
  )
);
alter table public.request_signature enable row level security;
revoke all on table public.request_signature from public, anon, authenticated;

-- A drawn signature: PNG only, 100 bytes to 150 KB.
create function private.signature_png(p_base64 text)
returns bytea
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_image bytea;
begin
  begin
    v_image := decode(regexp_replace(coalesce(p_base64, ''), '^data:image/png;base64,', ''), 'base64');
  exception when others then
    raise exception 'The signature image could not be read' using errcode = '22023';
  end;
  if length(v_image) < 100 or length(v_image) > 153600 then
    raise exception 'The signature image is empty or too large' using errcode = '22023';
  end if;
  if substring(v_image from 1 for 8) <> '\x89504e470d0a1a0a'::bytea then
    raise exception 'The signature must be a PNG image' using errcode = '22023';
  end if;
  return v_image;
end;
$$;

-- Signatures of one request as {"step": "data:image/png;base64,..."}.
create function private.request_signatures(p_kind text, p_request_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(s.step, 'data:image/png;base64,' || encode(s.image_data, 'base64')), '{}'::jsonb)
  from public.request_signature s
  where s.request_kind = p_kind and s.request_id = p_request_id;
$$;
revoke all on function private.request_signatures(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- My saved signature
-- ---------------------------------------------------------------------------------------------
create function public.app_get_my_signature()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  return (
    select 'data:image/png;base64,' || encode(s.image_data, 'base64')
    from public.app_user_signature s where s.auth_user_id = auth.uid()
  );
end;
$$;

create function public.app_save_my_signature(p_png_base64 text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_image bytea := private.signature_png(p_png_base64);
begin
  if not exists (select 1 from public.app_user where auth_user_id = auth.uid() and is_active) then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.app_user_signature (auth_user_id, image_data)
  values (auth.uid(), v_image)
  on conflict (auth_user_id) do update set image_data = excluded.image_data, updated_at = now();
end;
$$;

create function public.app_delete_my_signature()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.app_user_signature where auth_user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------------------------
-- Sign a step of a request. Only the person who did that step can sign it.
-- ---------------------------------------------------------------------------------------------
create function public.wf_sign_request(p_kind text, p_request_id uuid, p_step text, p_png_base64 text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_image bytea := private.signature_png(p_png_base64);
  v_leave public.branch_employee_leave_request;
  v_cash public.employee_app_cash_advance_request;
  v_allowed boolean := false;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;

  if p_kind = 'leave' then
    select * into v_leave from public.branch_employee_leave_request where id = p_request_id;
    if not found then raise exception 'Leave request not found' using errcode = 'P0002'; end if;
    v_allowed := case p_step
      when 'applicant' then v_user.employee_id is not null and v_user.employee_id = v_leave.requested_by_employee_id
      when 'prepared' then v_leave.prepared_by = v_user.auth_user_id
      when 'certified' then v_leave.certified_by = v_user.auth_user_id
      when 'manager_approved' then v_leave.manager_approved_by = v_user.auth_user_id
      when 'decided' then v_leave.decided_by = v_user.auth_user_id and v_leave.status = 'approved'
      else false
    end;
  elsif p_kind = 'cash_advance' then
    select * into v_cash from public.employee_app_cash_advance_request where id = p_request_id;
    if not found then raise exception 'Cash advance request not found' using errcode = 'P0002'; end if;
    v_allowed := case p_step
      when 'applicant' then v_user.employee_id is not null and v_user.employee_id = v_cash.employee_id
      when 'prepared' then v_cash.prepared_by = v_user.auth_user_id
      when 'approved' then v_cash.approved_by = v_user.auth_user_id
      else false
    end;
  else
    raise exception 'Unknown request kind' using errcode = '22023';
  end if;

  if not coalesce(v_allowed, false) then
    raise exception 'You can only sign the step you did yourself' using errcode = '42501';
  end if;

  insert into public.request_signature (request_kind, request_id, step, signer, signer_name, image_data)
  values (p_kind, p_request_id, p_step, v_user.auth_user_id, v_user.full_name, v_image)
  on conflict (request_kind, request_id, step) do update set
    signer = excluded.signer, signer_name = excluded.signer_name,
    image_data = excluded.image_data, signed_at = now();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- The forms return the signatures, plus what the paper leave form prints.
-- ---------------------------------------------------------------------------------------------
create function pg_temp.patch_function(p_signature text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_definition text := pg_get_functiondef(p_signature::regprocedure);
  v_nl text := case when position(chr(13) || chr(10) in v_definition) > 0 then chr(13) || chr(10) else chr(10) end;
  v_old text := replace(p_old, chr(10), v_nl);
  v_new text := replace(p_new, chr(10), v_nl);
  v_count integer;
begin
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception '% matched % times instead of once: %', p_signature, v_count, left(p_old, 80);
  end if;
  execute replace(v_definition, v_old, v_new);
end;
$$;

select pg_temp.patch_function(
  'public.wf_get_leave_form(uuid)',
  E'  return v_result || jsonb_build_object(\n    ''employment_classification'', v_employee.employment_classification,',
  E'  return v_result || jsonb_build_object(\n    ''signatures'', private.request_signatures(''leave'', v_request.id),\n    ''employee_phone'', v_employee.phone,\n    ''monthly_salary'', round(v_employee.daily_rate * 26, 2),\n    ''employment_classification'', v_employee.employment_classification,'
);

select pg_temp.patch_function(
  'public.wf_get_cash_advance_form(uuid)',
  E'    ''id'', r.id, ''ca_no'', r.ca_no,',
  E'    ''id'', r.id, ''signatures'', private.request_signatures(''cash_advance'', r.id), ''ca_no'', r.ca_no,'
);

revoke all on function private.signature_png(text) from public, anon, authenticated;
revoke all on function public.app_get_my_signature() from public, anon;
revoke all on function public.app_save_my_signature(text) from public, anon;
revoke all on function public.app_delete_my_signature() from public, anon;
revoke all on function public.wf_sign_request(text, uuid, text, text) from public, anon;
grant execute on function public.app_get_my_signature() to authenticated;
grant execute on function public.app_save_my_signature(text) to authenticated;
grant execute on function public.app_delete_my_signature() to authenticated;
grant execute on function public.wf_sign_request(text, uuid, text, text) to authenticated;
