-- The TAFI Admin and Guest employee lists also return employment_status_date (the date an employee was
-- terminated, resigned, ...). The profile form already saved it, but the page never got it back: it was not
-- shown after a refresh, and the next profile save wrote the empty value over it.
-- A new result column needs drop + create, so the same access is granted again.
do $migration$
declare
  v_name text;
  v_signature text;
  v_definition text;
  v_new text;
begin
  foreach v_name in array array['tafi_admin_list_employees', 'guest_list_employees'] loop
    v_signature := 'public.' || v_name || '(uuid)';
    v_definition := pg_get_functiondef(v_signature::regprocedure);
    v_new := replace(v_definition, 'regular_start_date date)', 'regular_start_date date, employment_status_date date)');
    v_new := regexp_replace(v_new, 'employee\.regular_start_date(\s+from public\.employee)', 'employee.regular_start_date, employee.employment_status_date\1');
    if length(v_new) - length(v_definition) <> length(', employment_status_date date') + length(', employee.employment_status_date') then
      raise exception '% does not look as expected; nothing was changed', v_signature;
    end if;
    execute 'drop function ' || v_signature;
    execute v_new;
    execute 'revoke all on function ' || v_signature || ' from public, anon, service_role';
    execute 'grant execute on function ' || v_signature || ' to authenticated';
  end loop;
end;
$migration$;
