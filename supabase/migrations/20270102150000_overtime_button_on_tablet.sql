-- The Overtime button on the left of the attendance tablet: tap it, then the face is scanned.
-- The tablet sends 'auto': the overtime starts when the employee has timed out, and ends when it is
-- already running. Nothing else is recorded from that scan; anyone who cannot use it is told why.
create or replace function public.attendance_tablet_overtime(
  p_session_token uuid, p_employee_code text, p_action text, p_photo_base64 text default null, p_similarity numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_today date := timezone('Asia/Manila', now())::date;
  v_admin_id uuid;
  v_employee_id uuid;
  v_action text := p_action;
  v_state public.branch_facial_attendance_scan_state;
begin
  select s.branch_admin_id into v_admin_id from public.branch_admin_session s where s.session_token = p_session_token;

  if p_action = 'auto' then
    select e.id into v_employee_id from public.employee e
    where e.branch_id = v_branch_id and e.employee_code = trim(p_employee_code) and e.employment_status = 'active';
    v_action := case private.facial_overtime_state(v_branch_id, v_employee_id)->>'state' when 'open' then 'out' when 'ready' then 'in' end;
    if v_action is null then
      select * into v_state from public.branch_facial_attendance_scan_state s
      where s.branch_id = v_branch_id and s.employee_id = v_employee_id and s.attendance_date = v_today;
      raise exception '%', case
        when private.attendance_day_locked(v_branch_id, v_today) then 'This attendance period is locked. Ask TAFI Admin to unlock it.'
        when v_state.is_invalid then 'This day needs TAFI Admin review.'
        when v_state.next_punch_number in (2, 4) then 'You are still on duty. Time out first, then tap Overtime.'
        when v_state.completed_pairs > 0 then 'Your next time in is already open. Scan without the Overtime button.'
        else 'Overtime starts after you finish your shift. Time in and time out first.'
      end using errcode = '22023';
    end if;
  end if;

  return private.facial_overtime_punch(v_branch_id, v_admin_id, p_employee_code, v_action, 'tablet', p_photo_base64, p_similarity);
end;
$$;
