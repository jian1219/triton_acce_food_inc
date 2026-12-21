-- Phone face attendance: also return the person's name, shown on the phone after a scan.
create or replace function public.phone_face_attendance_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.phone_attendance_employee();
  v_setting public.phone_face_attendance_setting;
  v_today date := timezone('Asia/Manila', now())::date;
  v_now time := timezone('Asia/Manila', now())::time;
  v_state public.branch_facial_attendance_scan_state;
  v_day_status text;
begin
  select a.status into v_day_status from public.employee_attendance a
  where a.employee_id = v_employee.id and a.attendance_date = v_today;
  select * into v_setting from public.phone_face_attendance_setting s where s.branch_id = v_employee.branch_id;
  select * into v_state from public.branch_facial_attendance_scan_state st
  where st.branch_id = v_employee.branch_id and st.employee_id = v_employee.id and st.attendance_date = v_today;
  return jsonb_build_object(
    'enabled', coalesce(v_setting.enabled, false),
    'open_now', coalesce(v_setting.enabled, false) and v_now between v_setting.start_time and v_setting.end_time,
    'start_time', v_setting.start_time,
    'end_time', v_setting.end_time,
    'branch_name', (select b.name from public.branch b where b.id = v_employee.branch_id),
    'employee_code', v_employee.employee_code,
    'employee_name', v_employee.name,
    'day_status', v_day_status,
    'enrolled', exists (select 1 from public.branch_employee_face_template t
      where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id),
    'next', case
      when v_state.is_invalid then 'INVALID'
      when v_state.next_punch_number is null and coalesce(v_day_status, 'not_marked') <> 'not_marked' then 'COMPLETE'
      when v_state.next_punch_number is null then 'IN_SHIFT_1'
      when v_state.next_punch_number = 1 then 'IN_SHIFT_1'
      when v_state.next_punch_number = 2 then 'OUT_SHIFT_1'
      when v_state.next_punch_number = 3 then 'IN_SHIFT_2'
      when v_state.next_punch_number = 4 then 'OUT_SHIFT_2'
      else 'COMPLETE' end,
    'punches', coalesce((
      select jsonb_agg(jsonb_build_object('punch_number', p.punch_number, 'punch_type', p.punch_type,
        'shift_block', p.shift_block, 'recorded_at', p.recorded_at, 'source', p.source) order by p.punch_number)
      from public.branch_facial_attendance_punch p
      where p.branch_id = v_employee.branch_id and p.employee_id = v_employee.id and p.attendance_date = v_today), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.phone_face_attendance_status() from public, anon;
grant execute on function public.phone_face_attendance_status() to authenticated;
