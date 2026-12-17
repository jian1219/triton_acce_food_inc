-- TAFI - HO cash advance requests go straight to the TAFI Admin, who alone approves or denies them.
-- Other branches keep Branch Admin (prepare) -> Store Manager (approve).

create or replace function public.wf_cash_advance_action(p_request_id uuid, p_action text, p_note text DEFAULT NULL::text)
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
$function$;

