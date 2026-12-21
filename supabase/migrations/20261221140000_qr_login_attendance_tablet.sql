-- QR sign-in codes (20261218380000, 20261218390000, 20261218400000) also sign in the branch
-- attendance tablet (/attendance) with its attendance-device account, so nobody has to type the
-- tablet's email and password. Made in Super Admin > QR sign-in like the others; a new code still
-- cancels the old one and the Super Admin can cancel a code.

do $$
declare
  v_signature text;
  v_definition text;
  v_count integer;
begin
  foreach v_signature in array array[
    'public.sa_create_login_codes(uuid[], integer)',
    'public.qr_login_peek(text)',
    'public.qr_login_redeem(text)'
  ] loop
    v_definition := pg_get_functiondef(v_signature::regprocedure);
    v_count := (length(v_definition)
      - length(replace(v_definition, '(''employee'', ''branch_admin'', ''store_manager'')', '')))
      / length('(''employee'', ''branch_admin'', ''store_manager'')');
    if v_count <> 1 then
      raise exception '% has % role lists instead of 1', v_signature, v_count;
    end if;
    v_definition := replace(v_definition,
      '(''employee'', ''branch_admin'', ''store_manager'')',
      '(''employee'', ''branch_admin'', ''store_manager'', ''attendance_device'')');
    v_definition := replace(v_definition,
      'is not an Employee, Branch Admin or Store Manager account',
      'is not an Employee, Branch Admin, Store Manager or attendance tablet account');
    execute v_definition;
  end loop;
end;
$$;
