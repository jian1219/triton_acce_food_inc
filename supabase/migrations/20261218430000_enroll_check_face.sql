-- "Check face" in the TAFI Admin phone app (Faces tab): the phone gets the same face templates as
-- the branch's attendance tablet (enrolled looks plus the learned recent look) and tells whether a
-- face would be recognized there. It only checks; nothing is recorded.
create or replace function public.enroll_face_templates(p_branch_id uuid)
returns table (employee_code text, embedding jsonb, source text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.current_app_user(array['super_admin', 'tafi_admin']::public.app_role[]);
  return query
  select e.employee_code::text, t.embedding, ('look_' || t.profile_slot)::text
  from public.branch_employee_face_template t
  join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id
  where t.branch_id = p_branch_id and e.employment_status = 'active'
  union all
  select e.employee_code::text, l.embedding, 'learned'::text
  from public.branch_employee_face_learned l
  join public.employee e on e.id = l.employee_id and e.branch_id = l.branch_id
  where l.branch_id = p_branch_id and e.employment_status = 'active'
    and exists (select 1 from public.branch_employee_face_template t where t.employee_id = l.employee_id and t.branch_id = l.branch_id);
end;
$$;

revoke all on function public.enroll_face_templates(uuid) from public, anon;
grant execute on function public.enroll_face_templates(uuid) to authenticated;
