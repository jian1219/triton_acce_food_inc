-- Super Admin can delete an account for good.
--
-- * Removes the sign-in (auth user). The app_user row and its session rows go with it (on delete cascade).
-- * History stays: approvals keep the stored approver names (the *_by columns become null), and the
--   audit log keeps the entry. Employee records and legacy profile rows (branch_admin, tafi_admin, ...)
--   are not deleted; the legacy row's password is replaced so it can no longer sign in. Creating a
--   new account with the same email later reuses that legacy row.
-- * You cannot delete your own account, or the last active Super Admin.

create or replace function public.sa_delete_account(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user public.app_user;
  v_dead_hash text := extensions.crypt(encode(extensions.gen_random_bytes(24), 'hex'), extensions.gen_salt('bf'));
begin
  perform private.require_super_admin();
  select * into v_user from public.app_user where auth_user_id = p_user for update;
  if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
  if p_user = auth.uid() then
    raise exception 'You cannot delete your own account' using errcode = '42501';
  end if;
  if v_user.role = 'super_admin'
     and (select count(*) from public.app_user where role = 'super_admin' and is_active and auth_user_id <> p_user) = 0 then
    raise exception 'At least one Super Admin must stay active' using errcode = '42501';
  end if;

  perform private.revoke_user_sessions(p_user);

  if v_user.profile_id is not null then
    case v_user.role
      when 'super_admin' then update public.super_admin set password_hash = v_dead_hash where id = v_user.profile_id;
      when 'tafi_admin' then update public.tafi_admin set password_hash = v_dead_hash where id = v_user.profile_id;
      when 'branch_admin' then update public.branch_admin set password_hash = v_dead_hash where id = v_user.profile_id;
      when 'accountant' then update public.accountant set password_hash = v_dead_hash where id = v_user.profile_id;
      when 'owner' then update public.guest_account set password_hash = v_dead_hash where id = v_user.profile_id;
      else null;
    end case;
  end if;

  perform private.audit('account_deleted', p_user, v_user.email, jsonb_build_object(
    'role', v_user.role, 'full_name', v_user.full_name, 'branch_id', v_user.branch_id, 'employee_id', v_user.employee_id
  ));

  delete from auth.users where id = p_user;
end;
$$;

revoke all on function public.sa_delete_account(uuid) from public, anon;
grant execute on function public.sa_delete_account(uuid) to authenticated;
