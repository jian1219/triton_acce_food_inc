-- Face recognition now makes its templates with SFace (128 numbers) instead of Human's own
-- descriptor (1024 numbers). The two cannot be compared, so the old templates are retired (kept in a
-- private backup table) and everyone re-enrolls once. Only 128-number templates are accepted from
-- now on, so a tablet still running the old app cannot save old-style templates.

create table if not exists private.face_template_retired (
  branch_id uuid not null,
  employee_id uuid not null,
  profile_slot smallint not null,
  embedding jsonb not null,
  enrolled_at timestamptz,
  enrolled_via text,
  retired_at timestamptz not null default now(),
  reason text not null
);

insert into private.face_template_retired (branch_id, employee_id, profile_slot, embedding, enrolled_at, enrolled_via, reason)
select branch_id, employee_id, profile_slot, embedding, enrolled_at, enrolled_via, 'replaced by SFace templates (re-enroll)'
from public.branch_employee_face_template
where jsonb_array_length(embedding) <> 128;

delete from public.branch_employee_face_template where jsonb_array_length(embedding) <> 128;
delete from public.branch_employee_face_learned where jsonb_array_length(embedding) <> 128;

alter table public.branch_employee_face_template
  add constraint branch_employee_face_template_sface_dim check (jsonb_array_length(embedding) = 128);
alter table public.branch_employee_face_learned
  add constraint branch_employee_face_learned_sface_dim check (jsonb_array_length(embedding) = 128);
