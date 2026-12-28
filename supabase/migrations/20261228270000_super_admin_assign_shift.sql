-- Super Admin > Attendance > Assign shift: the assigned (usual) shift of any branch's employees, as in
-- Branch Admin > Attendance, one by one or several together. The branch lock (20261228180000) is for
-- Branch Admins only and does not apply here. A new shift counts from the employee's next first
-- time in; a day already started keeps its shift (sa_change_day_shift changes that).
create function public.sa_list_employee_shifts()
returns table (employee_id uuid, employee_code text, employee_name text, employee_position text, branch_id uuid, branch_name text,
  assigned_shift text, today_shift text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return query
  select e.id, e.employee_code::text, e.name::text, e.position::text, b.id, b.name::text, e.assigned_shift::text, s.shift::text
  from public.employee e
  join public.branch b on b.id = e.branch_id
  left join public.branch_facial_attendance_scan_state s
    on s.branch_id = e.branch_id and s.employee_id = e.id and s.attendance_date = timezone('Asia/Manila', now())::date
  where e.employment_status = 'active'
  order by b.name, e.name, e.employee_code;
end;
$$;

-- p_shift null = no assigned shift (guessed from the first scan). Returns how many changed.
create function public.sa_set_employee_shift(p_employee_ids uuid[], p_shift text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift text := nullif(btrim(coalesce(p_shift, '')), '');
  v_employee public.employee;
  v_found integer := 0;
  v_changed integer := 0;
begin
  perform private.require_super_admin();
  if coalesce(cardinality(p_employee_ids), 0) = 0 then
    raise exception 'Choose an employee' using errcode = '22023';
  end if;
  for v_employee in
    select * from public.employee e where e.id = any (p_employee_ids) and e.employment_status = 'active' order by e.id for update
  loop
    v_found := v_found + 1;
    if v_shift is not null and not exists (
      select 1 from public.branch_attendance_shift bs where bs.branch_id = v_employee.branch_id and bs.shift_code = v_shift
    ) then
      raise exception '% is not a shift of the branch of %', v_shift, v_employee.name using errcode = '22023';
    end if;
    continue when v_employee.assigned_shift is not distinct from v_shift;
    update public.employee e set assigned_shift = v_shift, updated_at = now() where e.id = v_employee.id;
    perform private.audit('assigned_shift_changed', v_employee.id, v_employee.name,
      jsonb_build_object('from', coalesce(v_employee.assigned_shift, 'Not set'), 'to', coalesce(v_shift, 'Not set')));
    v_changed := v_changed + 1;
  end loop;
  if v_found <> (select count(distinct x) from unnest(p_employee_ids) x) then
    raise exception 'An employee is no longer active. Refresh the page.' using errcode = '22023';
  end if;
  return v_changed;
end;
$$;
revoke all on function public.sa_list_employee_shifts() from public, anon;
revoke all on function public.sa_set_employee_shift(uuid[], text) from public, anon;
grant execute on function public.sa_list_employee_shifts() to authenticated;
grant execute on function public.sa_set_employee_shift(uuid[], text) to authenticated;
