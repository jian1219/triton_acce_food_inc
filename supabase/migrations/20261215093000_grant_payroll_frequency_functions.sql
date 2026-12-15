-- Signed-in app users call these functions; each one checks its own session token.
-- (tafi_admin_assert_session stays internal: it is only called from inside other functions.)
grant execute on function public.branch_admin_is_contribution_period_range_enabled(uuid, date, date) to authenticated;
grant execute on function public.tafi_admin_list_branch_payroll_settings(uuid) to authenticated;
grant execute on function public.guest_list_branch_payroll_settings(uuid) to authenticated;
grant execute on function public.branch_admin_get_payroll_frequency(uuid) to authenticated;
grant execute on function public.tafi_admin_set_branch_payroll_frequency(uuid, uuid, text) to authenticated;
grant execute on function public.tafi_admin_update_other_deduction(uuid, uuid, uuid, text, date, date, text, numeric) to authenticated;
grant execute on function public.tafi_admin_delete_other_deduction(uuid, uuid, uuid) to authenticated;
grant execute on function public.tafi_admin_update_cash_advance_loan(uuid, uuid, uuid, date, numeric) to authenticated;
grant execute on function public.tafi_admin_delete_cash_advance_loan(uuid, uuid, uuid) to authenticated;
grant execute on function public.tafi_admin_delete_hdmf_payment(uuid, uuid, uuid) to authenticated;
grant execute on function public.tafi_admin_delete_hdmf_loan(uuid, uuid, uuid) to authenticated;
grant execute on function public.tafi_admin_delete_undertime_record(uuid, uuid, uuid) to authenticated;
grant execute on function public.tafi_admin_delete_other_overtime_hours(uuid, uuid, text, date, date) to authenticated;
