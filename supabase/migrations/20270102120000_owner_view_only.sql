-- The Owner only views: their TAFI session may call the functions that read and nothing else. Every other
-- function, and every new one, is refused until it is added to the 'owner_view' list below.
-- The last step of leave requests (public.wf_leave_action) does not use a TAFI session and stays with the Owner.

insert into private.device_scope_rpc (scope, rpc_name)
select 'owner_view', f.name
from unnest(array[
  'finance_month_dashboard', 'office_get_order_slip', 'office_get_receipt_photo', 'office_list_order_slip_branches',
  'office_list_order_slip_dates', 'office_list_order_slip_readings', 'office_list_order_slips',
  'office_list_receipt_photos', 'office_order_slip_reader_ready', 'tafi_admin_count_royalty_fee_receipts',
  'tafi_admin_get_announcement_attachment', 'tafi_admin_get_attendance_period_access_mode',
  'tafi_admin_get_contribution_period_settings', 'tafi_admin_get_contribution_schedule',
  'tafi_admin_get_employee_document', 'tafi_admin_get_employee_feed_post_image',
  'tafi_admin_get_employee_leave_request_attachment', 'tafi_admin_get_employee_photo',
  'tafi_admin_get_facial_attendance_progress', 'tafi_admin_get_manual_attendance_enabled',
  'tafi_admin_get_memo_attachment', 'tafi_admin_get_next_hoitf_number', 'tafi_admin_get_royalty_fee_receipt',
  'tafi_admin_get_weekly_payroll_data', 'tafi_admin_list_announcements', 'tafi_admin_list_ap_subsidiary_ledger',
  'tafi_admin_list_ap_supplier_masterlist', 'tafi_admin_list_attendance',
  'tafi_admin_list_attendance_period_controls', 'tafi_admin_list_attendance_submission_history',
  'tafi_admin_list_board_directors', 'tafi_admin_list_branch_admin_names',
  'tafi_admin_list_branch_cash_receipts_journal_entries', 'tafi_admin_list_branch_cdj_entries',
  'tafi_admin_list_branch_daily_inventory_access', 'tafi_admin_list_branch_daily_summary_cdj',
  'tafi_admin_list_branch_daily_summary_crj', 'tafi_admin_list_branch_deposits',
  'tafi_admin_list_branch_food_panda_transactions', 'tafi_admin_list_branch_gcash_transactions',
  'tafi_admin_list_branch_inventory', 'tafi_admin_list_branch_inventory_monthly_usage',
  'tafi_admin_list_branch_inventory_usage_history', 'tafi_admin_list_branch_inventory_with_reorder_level',
  'tafi_admin_list_branch_payroll_settings', 'tafi_admin_list_branch_sales_discounts',
  'tafi_admin_list_branch_sales_targets', 'tafi_admin_list_branch_stock_movements', 'tafi_admin_list_branches',
  'tafi_admin_list_cash_advance_loans', 'tafi_admin_list_cash_advance_payments',
  'tafi_admin_list_connect_employee_accounts', 'tafi_admin_list_employee_cash_advance_requests',
  'tafi_admin_list_employee_contributions', 'tafi_admin_list_employee_documents',
  'tafi_admin_list_employee_feed_posts', 'tafi_admin_list_employee_leave_credit_summary',
  'tafi_admin_list_employee_leave_credits', 'tafi_admin_list_employee_leave_requests',
  'tafi_admin_list_employee_operations_access', 'tafi_admin_list_employee_photo_thumbs',
  'tafi_admin_list_employee_rankings', 'tafi_admin_list_employees', 'tafi_admin_list_face_enrollment_employees',
  'tafi_admin_list_face_enrollments', 'tafi_admin_list_hdmf_loans', 'tafi_admin_list_hdmf_payments',
  'tafi_admin_list_hoitf_numbers', 'tafi_admin_list_inventory_information',
  'tafi_admin_list_inventory_information_with_visibility', 'tafi_admin_list_manual_stock_inventory_history',
  'tafi_admin_list_memos', 'tafi_admin_list_menu_items', 'tafi_admin_list_missing_daily_inputs',
  'tafi_admin_list_other_additions', 'tafi_admin_list_other_deductions', 'tafi_admin_list_other_holiday_pay',
  'tafi_admin_list_other_holiday_pay_rules', 'tafi_admin_list_other_overtime_hours', 'tafi_admin_list_overtime_hours',
  'tafi_admin_list_pending_stock_request_branches', 'tafi_admin_list_recipe_stock_items',
  'tafi_admin_list_royalty_fee_billings', 'tafi_admin_list_royalty_fee_receipts', 'tafi_admin_list_stock_batches',
  'tafi_admin_list_stock_card', 'tafi_admin_list_stock_card_items', 'tafi_admin_list_stock_count_items',
  'tafi_admin_list_stock_counts', 'tafi_admin_list_stock_deliveries', 'tafi_admin_list_stock_in_records',
  'tafi_admin_list_stock_in_scans', 'tafi_admin_list_stock_inventory', 'tafi_admin_list_stock_out_records',
  'tafi_admin_list_stock_request_preparation_history', 'tafi_admin_list_stock_request_preparation_items',
  'tafi_admin_list_stock_requests', 'tafi_admin_list_summary_stock_records', 'tafi_admin_list_tafi_cdj_entries',
  'tafi_admin_list_tuna_consumption', 'tafi_admin_list_tuna_products', 'tafi_admin_list_undertime_deductions',
  'tafi_admin_list_undertime_records', 'tafi_admin_menu_sales_summary', 'tafi_admin_menu_usage_report'
]) f(name);

-- Opens (or reuses) the TAFI session of a user whose role the caller has already checked.
drop function private.open_tafi_session_as(public.app_user, text, text);
create function private.open_tafi_session_as(p_user public.app_user, p_label text, p_user_agent text, p_scope text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agent text := left(p_user_agent, 300);
  v_profile uuid;
  v_token uuid;
  v_expires timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('sa_tafi_' || p_user.auth_user_id::text, 0));
  select p.tafi_admin_id into v_profile from private.super_admin_tafi_profile p where p.auth_user_id = p_user.auth_user_id;
  if v_profile is null then
    insert into public.tafi_admin (name, email, password_hash)
    values (p_user.full_name || ' (' || p_label || ')',
      replace(lower(p_label), ' ', '-') || '-' || p_user.auth_user_id || '@profile.invalid',
      extensions.crypt(gen_random_uuid()::text || gen_random_uuid()::text, extensions.gen_salt('bf')))
    returning id into v_profile;
    insert into private.super_admin_tafi_profile (auth_user_id, tafi_admin_id) values (p_user.auth_user_id, v_profile);
  end if;

  -- A refresh of the page on the same device keeps the session it has.
  select s.session_token, s.expires_at into v_token, v_expires
  from private.tafi_admin_session_store s
  where s.auth_user_id = p_user.auth_user_id and s.tafi_admin_id = v_profile and s.revoked_at is null
    and s.scope = p_scope
    and s.user_agent is not distinct from v_agent and s.expires_at > now() + interval '2 hours'
  order by s.expires_at desc
  limit 1;
  if v_token is null then
    v_token := gen_random_uuid();
    v_expires := now() + interval '12 hours';
    insert into private.tafi_admin_session_store (session_token, tafi_admin_id, expires_at, auth_user_id, user_agent, scope)
    values (v_token, v_profile, v_expires, p_user.auth_user_id, v_agent, p_scope);
  end if;
  return jsonb_build_object('session_token', v_token, 'expires_at', v_expires);
end;
$$;
revoke all on function private.open_tafi_session_as(public.app_user, text, text, text) from public, anon, authenticated;

create or replace function public.sa_open_tafi_session(p_user_agent text default null)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.open_tafi_session_as(private.require_super_admin(), 'Super Admin', p_user_agent, 'full');
$$;

create or replace function public.owner_open_tafi_session(p_user_agent text default null)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.open_tafi_session_as(private.current_app_user(array['owner']::public.app_role[]), 'Owner', p_user_agent, 'owner_view');
$$;

-- Dashboards an Owner already has open become view only right away.
update private.tafi_admin_session_store s
set scope = 'owner_view'
from public.app_user u
where u.auth_user_id = s.auth_user_id and u.role = 'owner' and s.scope = 'full';

-- Files (the HR cabinets) check the signed-in role, not the TAFI session: the Owner opens and downloads,
-- but no longer adds, changes or deletes.
create or replace function private.hr_can_edit(p_user public.app_user, p_file public.hr_file)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_user.role in ('tafi_admin', 'super_admin')
    or (p_user.role = 'branch_admin' and p_file.branch_id = p_user.branch_id and p_file.uploaded_by = p_user.auth_user_id)
$$;

do $m$
declare
  v_edit record;
  v_def text;
begin
  for v_edit in select * from (values
    ('public.hr_delete_file(uuid)', '''super_admin'', ''owner''', '''super_admin'''),
    ('public.hr_may_upload(text)', '''super_admin'', ''owner''', '''super_admin'''),
    ('public.hr_add_file(uuid, uuid, integer, text, text, date, text, text)', 'private.hr_user()',
      'private.current_app_user(array[''tafi_admin'', ''super_admin'', ''branch_admin'']::public.app_role[])'),
    ('public.hr_update_file(uuid, integer, text, text, date, text)', 'private.hr_user()',
      'private.current_app_user(array[''tafi_admin'', ''super_admin'', ''branch_admin'']::public.app_role[])')
  ) t(sig, old, new) loop
    v_def := replace(pg_get_functiondef(v_edit.sig::regprocedure), chr(13), '');
    if length(v_def) - length(replace(v_def, v_edit.old, '')) <> length(v_edit.old) then
      raise exception 'Expected one match in %', v_edit.sig;
    end if;
    execute replace(v_def, v_edit.old, v_edit.new);
  end loop;
end;
$m$;
