-- Cash advances the Store Manager or the Branch Admin file for themselves.
--   Store Manager's own request: the Branch Admin approves it in one step (no Owner); their
--   signature is printed on both the "prepared" and "approved" lines.
--   Branch Admin's own request: no "prepare" step; the Store Manager approves it. The Branch
--   Admin's applicant signature is also their "prepared" signature.
-- The request list now says which kind of requester it is (requester_role), so the apps show
-- the right step.

-- 'store_manager', 'branch_admin' or 'employee': who filed the request, by the employee record.
create or replace function private.wf_cash_requester_role(p_employee_id uuid)
returns text
language sql stable security definer set search_path to ''
as $$
  select case
    when exists (select 1 from public.app_user u where u.role = 'store_manager' and u.is_active and u.employee_id = p_employee_id) then 'store_manager'
    when exists (select 1 from public.app_user u where u.role = 'branch_admin' and u.is_active and u.employee_id = p_employee_id) then 'branch_admin'
    else 'employee'
  end
$$;
revoke all on function private.wf_cash_requester_role(uuid) from public;

CREATE OR REPLACE FUNCTION public.wf_cash_advance_action(p_request_id uuid, p_action text, p_note text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user public.app_user;
  v_request public.employee_app_cash_advance_request;
  v_employee public.employee;
  v_loan_id uuid;
  v_note text := nullif(trim(p_note), '');
  v_is_head_office boolean;
  v_requester text;
  v_preparer public.app_user;
  v_allowed boolean;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;

  select * into v_request from public.employee_app_cash_advance_request where id = p_request_id for update;
  if not found then raise exception 'Cash advance request not found' using errcode = 'P0002'; end if;
  select * into v_employee from public.employee where id = v_request.employee_id;

  select b.name = 'TAFI - HO' into v_is_head_office from public.branch b where b.id = v_request.branch_id;

  -- TAFI - HO has no Branch Admin or Store Manager: its requests go straight to the TAFI Admin,
  -- and only the TAFI Admin approves or denies them.
  if v_is_head_office and p_action in ('prepare', 'approve', 'reject') then
    if v_user.role <> 'tafi_admin' then
      raise exception 'TAFI - HO cash advances are approved by the TAFI Admin only' using errcode = '42501';
    end if;
    if v_user.employee_id is not null and v_user.employee_id = v_request.employee_id then
      raise exception 'You cannot approve or deny your own cash advance' using errcode = '42501';
    end if;
    if v_request.status not in ('pending', 'prepared') then
      raise exception 'This request was already approved or closed' using errcode = '22023';
    end if;

    if p_action = 'prepare' then
      raise exception 'TAFI - HO requests need no preparing: approve or deny them' using errcode = '22023';
    elsif p_action = 'approve' then
      if v_employee.branch_id <> v_request.branch_id then
        raise exception 'The employee has moved to another branch; ask them to file it again' using errcode = '22023';
      end if;
      insert into public.branch_employee_cash_advance_loan (
        branch_id, employee_code, advance_date, advance_amount, created_by_branch_admin_id, created_by_tafi_admin_id
      ) values (
        v_request.branch_id, v_employee.employee_code, private.manila_today(), v_request.amount, null, v_user.profile_id
      ) returning id into v_loan_id;
      update public.employee_app_cash_advance_request set
        status = 'approved', approved_at = now(), approved_by = v_user.auth_user_id,
        approved_by_name = v_user.full_name, release_date = private.manila_today(),
        approved_cash_advance_loan_id = v_loan_id, remarks = coalesce(v_note, remarks), updated_at = now()
      where id = v_request.id;
      perform private.audit('cash_advance_approved', v_request.id, v_request.ca_no, jsonb_build_object('loan_id', v_loan_id, 'head_office', true));
      return 'approved';
    else
      if v_note is null then raise exception 'Write the reason for denying the request' using errcode = '22023'; end if;
      update public.employee_app_cash_advance_request set
        status = 'rejected', rejected_at = now(), rejected_by = v_user.auth_user_id,
        rejected_by_name = v_user.full_name, rejection_reason = left(v_note, 500),
        rejected_stage = v_request.status, updated_at = now()
      where id = v_request.id;
      perform private.audit('cash_advance_denied', v_request.id, v_request.ca_no, jsonb_build_object('head_office', true));
      return 'rejected';
    end if;
  end if;

  if v_user.role in ('branch_admin', 'store_manager') and v_user.branch_id <> v_request.branch_id
     and v_user.employee_id is distinct from v_request.employee_id then
    raise exception 'This request belongs to another branch' using errcode = '42501';
  end if;
  if v_user.role = 'employee' and v_user.employee_id <> v_request.employee_id then
    raise exception 'This is not your request' using errcode = '42501';
  end if;

  -- A Store Manager's or Branch Admin's own request skips the step they would do themselves:
  -- the Branch Admin approves a Store Manager's request, and the Store Manager approves a Branch
  -- Admin's request, each in one step.
  v_requester := private.wf_cash_requester_role(v_request.employee_id);
  if v_requester in ('store_manager', 'branch_admin') and p_action in ('prepare', 'approve', 'reject') then
    if v_user.employee_id is not null and v_user.employee_id = v_request.employee_id then
      raise exception 'You cannot prepare, approve or deny your own cash advance' using errcode = '42501';
    end if;
    if v_request.status not in ('pending', 'prepared') then
      raise exception 'This request was already approved or closed' using errcode = '22023';
    end if;
    if v_requester = 'store_manager' then
      v_allowed := v_user.role = 'branch_admin'
        or (v_user.role = 'owner' and v_request.status = 'prepared' and private.wf_can_act_as_manager(v_user, v_request.employee_id));
      if not v_allowed then
        raise exception 'The Branch Admin approves the Store Manager''s own cash advance' using errcode = '42501';
      end if;
    else
      if v_user.role <> 'store_manager' then
        raise exception 'The Store Manager approves the Branch Admin''s own cash advance' using errcode = '42501';
      end if;
    end if;

    if p_action = 'prepare' then
      raise exception 'This request needs no preparing: approve or deny it' using errcode = '22023';
    elsif p_action = 'approve' then
      if v_employee.branch_id <> v_request.branch_id then
        raise exception 'The employee has moved to another branch; ask them to file it again' using errcode = '22023';
      end if;
      -- "Prepared by" on the form: the approving Branch Admin for a Store Manager's request,
      -- the requesting Branch Admin for their own request.
      if v_requester = 'store_manager' and v_user.role = 'branch_admin' then
        v_preparer := v_user;
      else
        select * into v_preparer from public.app_user
        where role = 'branch_admin' and is_active and employee_id = v_request.employee_id
        order by created_at limit 1;
      end if;
      insert into public.branch_employee_cash_advance_loan (
        branch_id, employee_code, advance_date, advance_amount, created_by_branch_admin_id
      ) values (
        v_request.branch_id, v_employee.employee_code, private.manila_today(), v_request.amount,
        coalesce(v_request.prepared_by_branch_admin_id, v_preparer.profile_id)
      ) returning id into v_loan_id;
      update public.employee_app_cash_advance_request set
        status = 'approved', approved_at = now(), approved_by = v_user.auth_user_id,
        approved_by_name = v_user.full_name, release_date = private.manila_today(),
        prepared_at = coalesce(prepared_at, now()),
        prepared_by = coalesce(prepared_by, v_preparer.auth_user_id),
        prepared_by_name = coalesce(prepared_by_name, v_preparer.full_name),
        prepared_by_branch_admin_id = coalesce(prepared_by_branch_admin_id, v_preparer.profile_id),
        approved_cash_advance_loan_id = v_loan_id, remarks = coalesce(v_note, remarks), updated_at = now()
      where id = v_request.id;
      -- A Branch Admin's own request: their applicant signature is also their "prepared" one.
      if v_requester = 'branch_admin' then
        insert into public.request_signature (request_kind, request_id, step, signer, signer_name, image_data)
        select 'cash_advance', s.request_id, 'prepared', s.signer, s.signer_name, s.image_data
        from public.request_signature s
        where s.request_kind = 'cash_advance' and s.request_id = v_request.id and s.step = 'applicant'
        on conflict (request_kind, request_id, step) do nothing;
      end if;
      perform private.audit('cash_advance_approved', v_request.id, v_request.ca_no,
        jsonb_build_object('loan_id', v_loan_id, 'own_request_of', v_requester));
      return 'approved';
    else
      if v_note is null then raise exception 'Write the reason for denying the request' using errcode = '22023'; end if;
      update public.employee_app_cash_advance_request set
        status = 'rejected', rejected_at = now(), rejected_by = v_user.auth_user_id,
        rejected_by_name = v_user.full_name, rejection_reason = left(v_note, 500),
        rejected_stage = v_request.status, updated_at = now()
      where id = v_request.id;
      perform private.audit('cash_advance_denied', v_request.id, v_request.ca_no, jsonb_build_object('own_request_of', v_requester));
      return 'rejected';
    end if;
  end if;

  if p_action = 'prepare' then
    if v_user.role <> 'branch_admin' then raise exception 'Only the Branch Admin prepares cash advances' using errcode = '42501'; end if;
    if v_request.status <> 'pending' then raise exception 'This request was already prepared or closed' using errcode = '22023'; end if;
    update public.employee_app_cash_advance_request set
      status = 'prepared', prepared_at = now(), prepared_by = v_user.auth_user_id,
      prepared_by_name = v_user.full_name, prepared_by_branch_admin_id = v_user.profile_id,
      remarks = coalesce(v_note, remarks), updated_at = now()
    where id = v_request.id;
    perform private.audit('cash_advance_prepared', v_request.id, v_request.ca_no);
    return 'prepared';

  elsif p_action = 'approve' then
    if v_user.role = 'store_manager' and v_user.employee_id = v_request.employee_id then
      raise exception 'You cannot approve your own cash advance. The Owner approves it instead.' using errcode = '42501';
    end if;
    if not private.wf_can_act_as_manager(v_user, v_request.employee_id) then raise exception 'Only the Store Manager approves cash advances' using errcode = '42501'; end if;
    if v_request.status <> 'prepared' then raise exception 'The Branch Admin must prepare this request first' using errcode = '22023'; end if;
    if v_employee.branch_id <> v_request.branch_id then
      raise exception 'The employee has moved to another branch; ask the Branch Admin to file it again' using errcode = '22023';
    end if;
    insert into public.branch_employee_cash_advance_loan (
      branch_id, employee_code, advance_date, advance_amount, created_by_branch_admin_id
    ) values (
      v_request.branch_id, v_employee.employee_code, private.manila_today(), v_request.amount,
      v_request.prepared_by_branch_admin_id
    ) returning id into v_loan_id;
    update public.employee_app_cash_advance_request set
      status = 'approved', approved_at = now(), approved_by = v_user.auth_user_id,
      approved_by_name = v_user.full_name, release_date = private.manila_today(),
      approved_cash_advance_loan_id = v_loan_id, updated_at = now()
    where id = v_request.id;
    perform private.audit('cash_advance_approved', v_request.id, v_request.ca_no, jsonb_build_object('loan_id', v_loan_id));
    return 'approved';

  elsif p_action = 'reject' then
    if not ((v_user.role = 'branch_admin' and v_request.status = 'pending')
         or (v_request.status = 'prepared' and private.wf_can_act_as_manager(v_user, v_request.employee_id))) then
      raise exception 'You cannot deny this request at its current step' using errcode = '42501';
    end if;
    if v_note is null then raise exception 'Write the reason for denying the request' using errcode = '22023'; end if;
    update public.employee_app_cash_advance_request set
      status = 'rejected', rejected_at = now(), rejected_by = v_user.auth_user_id,
      rejected_by_name = v_user.full_name, rejection_reason = left(v_note, 500),
      rejected_stage = v_request.status, updated_at = now()
    where id = v_request.id;
    perform private.audit('cash_advance_denied', v_request.id, v_request.ca_no);
    return 'rejected';

  elsif p_action = 'cancel' then
    if v_user.employee_id is distinct from v_request.employee_id then raise exception 'Only the employee can cancel the request' using errcode = '42501'; end if;
    if v_request.status not in ('pending', 'prepared') then raise exception 'This request can no longer be cancelled' using errcode = '22023'; end if;
    update public.employee_app_cash_advance_request set status = 'cancelled', updated_at = now() where id = v_request.id;
    return 'cancelled';
  end if;

  raise exception 'Unknown action' using errcode = '22023';
end;
$function$
;

CREATE OR REPLACE FUNCTION public.wf_sign_request(p_kind text, p_request_id uuid, p_step text, p_png_base64 text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  -- One person both prepared and approved (a Store Manager's own cash advance, approved by the
  -- Branch Admin in one step): the same signature goes on both lines of the form.
  if p_kind = 'cash_advance' and p_step = 'approved' and v_cash.prepared_by = v_user.auth_user_id then
    insert into public.request_signature (request_kind, request_id, step, signer, signer_name, image_data)
    values (p_kind, p_request_id, 'prepared', v_user.auth_user_id, v_user.full_name, v_image)
    on conflict (request_kind, request_id, step) do update set
      signer = excluded.signer, signer_name = excluded.signer_name,
      image_data = excluded.image_data, signed_at = now();
  end if;
end;
$function$
;

drop function public.wf_list_cash_advance_requests(uuid, text);
CREATE OR REPLACE FUNCTION public.wf_list_cash_advance_requests(p_branch_id uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, ca_no text, branch_id uuid, branch_name text, employee_id uuid, employee_code text, employee_name text, employee_position text, payee text, department text, purpose text, amount numeric, advance_date date, release_date date, status text, submitted_at timestamp with time zone, prepared_at timestamp with time zone, prepared_by_name text, approved_at timestamp with time zone, approved_by_name text, rejected_at timestamp with time zone, rejected_by_name text, rejection_reason text, rejected_stage text, loan_id uuid, loan_paid numeric, loan_balance numeric, requester_role text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user public.app_user;
  v_branch uuid;
  v_employee_id uuid;
begin
  select * into v_user from public.app_user where auth_user_id = auth.uid() and is_active;
  if not found then raise exception 'Not signed in' using errcode = '42501'; end if;
  if v_user.role = 'employee' then
    v_employee_id := v_user.employee_id;
  else
    v_branch := private.wf_scope_branch(v_user, p_branch_id);
  end if;

  return query
  select r.id, r.ca_no, r.branch_id, b.name, e.id, e.employee_code, e.name, e.position,
    r.payee, r.department, r.purpose, r.amount, r.advance_date, r.release_date, r.status, r.submitted_at,
    r.prepared_at, r.prepared_by_name, r.approved_at, r.approved_by_name,
    r.rejected_at, r.rejected_by_name, r.rejection_reason, r.rejected_stage,
    r.approved_cash_advance_loan_id,
    paid.amount,
    case when loan.id is null then null else greatest(loan.advance_amount - coalesce(paid.amount, 0), 0) end,
    private.wf_cash_requester_role(r.employee_id)
  from public.employee_app_cash_advance_request r
  join public.employee e on e.id = r.employee_id
  join public.branch b on b.id = r.branch_id
  left join public.branch_employee_cash_advance_loan loan on loan.id = r.approved_cash_advance_loan_id
  left join lateral (
    select coalesce(sum(p.amount), 0) as amount
    from public.branch_employee_cash_advance_payment p where p.advance_id = loan.id
  ) paid on loan.id is not null
  where (v_employee_id is null or r.employee_id = v_employee_id)
    and (v_branch is null or r.branch_id = v_branch)
    and (p_status is null or r.status = p_status)
  order by r.submitted_at desc;
end;
$function$
;
revoke all on function public.wf_list_cash_advance_requests(uuid, text) from public;
grant execute on function public.wf_list_cash_advance_requests(uuid, text) to authenticated;

CREATE OR REPLACE FUNCTION private.push_on_cash_advance_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_name text;
  v_body text;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return null;
  end if;

  select name into v_name from public.employee where id = new.employee_id;
  v_body := concat_ws(' · ', coalesce(v_name, new.payee), '₱' || to_char(new.amount, 'FM999,999,990.00'), new.ca_no);

  if new.status = 'pending' and private.wf_cash_requester_role(new.employee_id) = 'branch_admin' then
    perform private.push_send(private.push_users('store_manager', new.branch_id, new.employee_id), 'Branch Admin cash advance to approve', v_body, 'cash-' || new.id);
  elsif new.status = 'pending' and private.wf_cash_requester_role(new.employee_id) = 'store_manager' then
    perform private.push_send(private.push_users('branch_admin', new.branch_id, new.employee_id), 'Store Manager cash advance to approve', v_body, 'cash-' || new.id);
  elsif new.status = 'pending' then
    perform private.push_send(private.push_users('branch_admin', new.branch_id), 'Cash advance to prepare', v_body, 'cash-' || new.id);
  elsif new.status = 'prepared' then
    if private.push_is_store_manager(new.employee_id) then
      perform private.push_send(private.push_users('owner', new.branch_id), 'Store Manager cash advance to approve', v_body, 'cash-' || new.id);
    else
      perform private.push_send(private.push_users('store_manager', new.branch_id, new.employee_id), 'Cash advance to approve', v_body, 'cash-' || new.id);
    end if;
  elsif tg_op = 'UPDATE' and new.status in ('approved', 'rejected') then
    perform private.push_send(
      private.push_applicant_users(new.employee_id),
      case when new.status = 'approved' then 'Your cash advance was approved' else 'Your cash advance was not approved' end,
      v_body,
      'cash-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'Cash advance notification skipped: %', sqlerrm;
  return null;
end;
$function$
;
