-- "column reference "id" is ambiguous": these functions return a column named id, so an
-- unqualified id inside them clashes with it. Qualify the table column instead.

create function pg_temp.patch_function(p_signature text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_definition text := pg_get_functiondef(p_signature::regprocedure);
  v_count integer;
begin
  v_count := (length(v_definition) - length(replace(v_definition, p_old, ''))) / length(p_old);
  if v_count <> 1 then
    raise exception '% matched % times instead of once: %', p_signature, v_count, p_old;
  end if;
  execute replace(v_definition, p_old, p_new);
end;
$$;

-- Employee app (and Store Manager "My Leave"): list own leave requests.
select pg_temp.patch_function(
  'public.wf_list_leave_requests(uuid, text)',
  'select * into v_employee from public.employee where id = v_user.employee_id;',
  'select * into v_employee from public.employee emp where emp.id = v_user.employee_id;'
);

-- TAFI Admin leave credits page: branch check.
select pg_temp.patch_function(
  'public.tafi_admin_list_employee_leave_requests(uuid, uuid)',
  'select 1 from public.branch where id = p_branch_id',
  'select 1 from public.branch br where br.id = p_branch_id'
);
