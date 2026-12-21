-- Phone apps (Employee, TAFI Admin, Branch Admin, Store Manager) stay signed in for 30 days, like
-- the branch devices (20261218120000_device_sessions_30_days). Their workspace session now lasts
-- 30 days. On a laptop the app still asks for the password again after 12 hours (src/lib/session.js
-- isSignInTooOld), which ends the session there. The Super Admin can end any session at any time.

create function pg_temp.patch_function(p_signature text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_definition text := pg_get_functiondef(p_signature::regprocedure);
  v_nl text := case when position(chr(13) || chr(10) in v_definition) > 0 then chr(13) || chr(10) else chr(10) end;
  v_old text := replace(p_old, chr(10), v_nl);
  v_new text := replace(p_new, chr(10), v_nl);
  v_count integer;
begin
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception '% matched % times instead of once: %', p_signature, v_count, left(p_old, 80);
  end if;
  execute replace(v_definition, v_old, v_new);
end;
$$;

select pg_temp.patch_function(
  'public.app_start_session(text)',
  E'  case v_user.role\n    when ''super_admin'' then',
  E'  if v_user.role in (''employee'', ''tafi_admin'', ''branch_admin'', ''store_manager'') then\n'
  || E'    v_expires := now() + interval ''30 days'';\n'
  || E'  end if;\n\n'
  || E'  case v_user.role\n    when ''super_admin'' then'
);
