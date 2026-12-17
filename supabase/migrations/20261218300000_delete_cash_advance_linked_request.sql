-- Deleting a cash advance that came from a phone-app request failed: the request still pointed
-- at the cash advance (foreign key employee_app_cash_advance_req_approved_cash_advance_loan_i_fkey).
-- Now the request is unlinked and marked cancelled, so it no longer shows as approved with a
-- balance that does not exist. The key also unlinks by itself if a cash advance is removed any
-- other way.

alter table public.employee_app_cash_advance_request
  drop constraint employee_app_cash_advance_req_approved_cash_advance_loan_i_fkey,
  add constraint employee_app_cash_advance_req_approved_cash_advance_loan_i_fkey
    foreign key (approved_cash_advance_loan_id)
    references public.branch_employee_cash_advance_loan(id) on delete set null;

create or replace function public.tafi_admin_delete_cash_advance_loan(p_session_token uuid, p_branch_id uuid, p_advance_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.tafi_admin_assert_session(p_session_token);

  if not exists (
    select 1 from public.branch_employee_cash_advance_loan
    where id = p_advance_id and branch_id = p_branch_id
  ) then
    raise exception 'Cash advance was not found in this branch';
  end if;

  update public.employee_app_cash_advance_request
  set status = 'cancelled',
      approved_cash_advance_loan_id = null,
      remarks = 'The approved cash advance was deleted by the TAFI Admin.',
      updated_at = now()
  where approved_cash_advance_loan_id = p_advance_id;

  delete from public.branch_employee_cash_advance_payment
  where advance_id = p_advance_id
    and branch_id = p_branch_id;

  delete from public.branch_employee_cash_advance_loan
  where id = p_advance_id
    and branch_id = p_branch_id;

  return true;
end;
$function$;
