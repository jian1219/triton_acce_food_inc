-- The Accountant phone app (/accountant-app) has the same Memo menu as the other phone apps: the
-- Accountant can read TAFI's memos and gets a phone notification for a new one.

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
  'public.app_list_memos(integer)',
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner']$q$,
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner', 'accountant']$q$
);
select pg_temp.patch_function(
  'public.app_get_memo_attachment(uuid)',
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner']$q$,
  $q$array['branch_admin', 'store_manager', 'employee', 'tafi_admin', 'owner', 'accountant']$q$
);
select pg_temp.patch_function(
  'private.push_on_memo()',
  $q$role in ('branch_admin', 'store_manager', 'employee')$q$,
  $q$role in ('branch_admin', 'store_manager', 'employee', 'accountant')$q$
);
