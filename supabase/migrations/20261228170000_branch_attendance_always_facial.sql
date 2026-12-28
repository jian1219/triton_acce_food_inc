-- The Branch Admin no longer chooses between manual and automatic facial attendance: the choice is
-- removed from the page, and the database refuses 'manual' (an old open page could still send it,
-- which would stop face scans for the branch that day). The attendance tablet and the phone apps
-- keep turning facial attendance on by themselves each day. Whether a branch may type attendance
-- by hand stays TAFI Admin's setting (branch_manual_attendance_access), unchanged.
do $mig$
declare
  v_def text := pg_get_functiondef('public.branch_admin_set_attendance_mode(uuid, date, text)'::regprocedure);
  v_new text;
begin
  -- \s+ : the stored function has Windows line ends.
  v_new := regexp_replace(v_def,
    'if p_mode is null or p_mode not in \(''manual'', ''facial''\) then\s+raise exception ''Select either manual or facial attendance'';',
    'if p_mode is distinct from ''facial'' then
    raise exception ''Attendance is always automatic facial. The branch cannot change this.'';');
  if v_new = v_def then
    raise exception 'branch_admin_set_attendance_mode is not as expected';
  end if;
  execute v_new;
end;
$mig$;
