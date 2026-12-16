-- Branch devices (attendance tablet, stock scanner phone) run all day, every day, unattended.
-- Their workspace session now lasts 30 days instead of 12 hours, and the app renews it on its
-- own before then. Device sessions can only reach their own scope's functions (device_scope_rpc),
-- and the Super Admin can still end them at any time (Disable / Sign out everywhere).
-- People's accounts keep the 12-hour limit.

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
  E'      if v_user.role = ''branch_admin'' then\n        v_branch_admin_id := v_user.profile_id;',
  E'      if v_user.role in (''attendance_device'', ''scanner_device'') then\n'
  || E'        v_expires := now() + interval ''30 days'';\n'
  || E'      end if;\n'
  || E'      if v_user.role = ''branch_admin'' then\n        v_branch_admin_id := v_user.profile_id;'
);
