-- QR sign-in codes (Super Admin > QR sign-in) also for the TAFI Admin app (/tafi-app) and the
-- Accountant app (/accountant-app). Same rules as the other apps: a new code cancels the old one,
-- and the Super Admin can turn a code off or cancel it. Never for a Super Admin account.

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
  'public.sa_create_login_codes(uuid[], integer)',
  $q$('employee', 'branch_admin', 'store_manager', 'attendance_device')$q$,
  $q$('employee', 'branch_admin', 'store_manager', 'attendance_device', 'tafi_admin', 'accountant')$q$
);
select pg_temp.patch_function(
  'public.qr_login_peek(text)',
  $q$('employee', 'branch_admin', 'store_manager', 'attendance_device')$q$,
  $q$('employee', 'branch_admin', 'store_manager', 'attendance_device', 'tafi_admin', 'accountant')$q$
);
select pg_temp.patch_function(
  'public.qr_login_redeem(text)',
  $q$('employee', 'branch_admin', 'store_manager', 'attendance_device')$q$,
  $q$('employee', 'branch_admin', 'store_manager', 'attendance_device', 'tafi_admin', 'accountant')$q$
);
select pg_temp.patch_function(
  'public.sa_create_login_codes(uuid[], integer)',
  $q$is not an Employee, Branch Admin, Store Manager or attendance tablet account$q$,
  $q$is not an Employee, Branch Admin, Store Manager, TAFI Admin, Accountant or attendance tablet account$q$
);
