-- Daily face learning for the attendance tablet.
--
-- Faces change a little from day to day (makeup, hair, tiredness, light). After an employee's
-- first confident scan of the day, the tablet keeps that day's face template as a sample. The
-- average of the last 7 sample days becomes a "recent look" that the tablet also matches against.
--
-- Safety:
-- * The enrolled looks (slot 1 and 2, set by a manager) are never changed by learning.
-- * A sample is only accepted right after this tablet recorded a punch for that employee
--   (within 3 minutes), at most one per day, and only if it still resembles an enrolled look.
-- * Re-enrolling the everyday look, or removing the face, clears the learned samples.
-- * Only templates (numbers) are stored, never photos.

create table public.branch_employee_face_sample (
  branch_id uuid not null references public.branch(id) on delete cascade,
  employee_id uuid not null references public.employee(id) on delete cascade,
  sample_date date not null,
  embedding jsonb not null check (jsonb_typeof(embedding) = 'array'),
  created_at timestamptz not null default now(),
  primary key (branch_id, employee_id, sample_date)
);

create table public.branch_employee_face_learned (
  branch_id uuid not null references public.branch(id) on delete cascade,
  employee_id uuid not null references public.employee(id) on delete cascade,
  embedding jsonb not null check (jsonb_typeof(embedding) = 'array'),
  sample_days integer not null,
  updated_at timestamptz not null default now(),
  primary key (branch_id, employee_id)
);

alter table public.branch_employee_face_sample enable row level security;
alter table public.branch_employee_face_learned enable row level security;
revoke all on table public.branch_employee_face_sample, public.branch_employee_face_learned from public, anon, authenticated;

-- Cosine similarity of two templates.
create function private.face_cosine(p_a jsonb, p_b jsonb)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select case when sqrt(sum(a.v::float8 * a.v::float8)) * sqrt(sum(b.v::float8 * b.v::float8)) = 0 then 0
    else sum(a.v::float8 * b.v::float8) / (sqrt(sum(a.v::float8 * a.v::float8)) * sqrt(sum(b.v::float8 * b.v::float8))) end
  from jsonb_array_elements_text(p_a) with ordinality as a(v, i)
  join jsonb_array_elements_text(p_b) with ordinality as b(v, i) on b.i = a.i
$$;

-- Rebuild the "recent look" from the last 7 sample days (needs at least 2 days).
create function private.face_rebuild_learned(p_branch_id uuid, p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer;
  v_mean jsonb;
begin
  delete from public.branch_employee_face_sample s
  where s.branch_id = p_branch_id and s.employee_id = p_employee_id
    and s.sample_date not in (
      select s2.sample_date from public.branch_employee_face_sample s2
      where s2.branch_id = p_branch_id and s2.employee_id = p_employee_id
      order by s2.sample_date desc limit 7
    );

  select count(*) into v_days from public.branch_employee_face_sample
  where branch_id = p_branch_id and employee_id = p_employee_id;

  if v_days < 2 then
    delete from public.branch_employee_face_learned where branch_id = p_branch_id and employee_id = p_employee_id;
    return;
  end if;

  with parts as (
    select e.i, avg(e.v::float8) as v
    from public.branch_employee_face_sample s
    cross join lateral jsonb_array_elements_text(s.embedding) with ordinality as e(v, i)
    where s.branch_id = p_branch_id and s.employee_id = p_employee_id
    group by e.i
  ), norm as (select sqrt(sum(v * v)) as n from parts)
  select jsonb_agg(to_jsonb(parts.v / nullif(norm.n, 0)) order by parts.i) into v_mean
  from parts, norm;

  insert into public.branch_employee_face_learned (branch_id, employee_id, embedding, sample_days, updated_at)
  values (p_branch_id, p_employee_id, v_mean, v_days, now())
  on conflict (branch_id, employee_id) do update
  set embedding = excluded.embedding, sample_days = excluded.sample_days, updated_at = now();
end;
$$;

-- A new everyday look (slot 1) starts learning again; no enrolled look left = nothing to learn from.
create function private.face_template_reset_learning()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if not exists (
      select 1 from public.branch_employee_face_template t
      where t.branch_id = old.branch_id and t.employee_id = old.employee_id
    ) then
      delete from public.branch_employee_face_sample where branch_id = old.branch_id and employee_id = old.employee_id;
      delete from public.branch_employee_face_learned where branch_id = old.branch_id and employee_id = old.employee_id;
    end if;
    return old;
  end if;
  if new.profile_slot = 1 then
    delete from public.branch_employee_face_sample where branch_id = new.branch_id and employee_id = new.employee_id;
    delete from public.branch_employee_face_learned where branch_id = new.branch_id and employee_id = new.employee_id;
  end if;
  return new;
end;
$$;

create trigger branch_employee_face_template_reset_learning
after insert or update of embedding or delete on public.branch_employee_face_template
for each row execute function private.face_template_reset_learning();

revoke all on function private.face_cosine(jsonb, jsonb) from public, anon, authenticated;
revoke all on function private.face_rebuild_learned(uuid, uuid) from public, anon, authenticated;
revoke all on function private.face_template_reset_learning() from public, anon, authenticated;

-- Templates the tablet matches against: enrolled looks plus the learned recent look.
create function public.attendance_tablet_face_templates(p_session_token uuid)
returns table (employee_code text, embedding jsonb, source text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
begin
  return query
  select e.employee_code, t.embedding, ('look_' || t.profile_slot)::text
  from public.branch_employee_face_template t
  join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id
  where t.branch_id = v_branch_id and e.employment_status = 'active'
  union all
  select e.employee_code, l.embedding, 'learned'::text
  from public.branch_employee_face_learned l
  join public.employee e on e.id = l.employee_id and e.branch_id = l.branch_id
  where l.branch_id = v_branch_id and e.employment_status = 'active'
    and exists (select 1 from public.branch_employee_face_template t where t.employee_id = l.employee_id and t.branch_id = l.branch_id);
end;
$$;

-- Keep today's face as a learning sample (first confident scan of the day).
create function public.attendance_tablet_learn_face(p_session_token uuid, p_employee_code text, p_embedding jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
  v_today date := timezone('Asia/Manila', now())::date;
  v_employee_id uuid;
  v_best double precision;
begin
  if jsonb_typeof(p_embedding) is distinct from 'array'
     or jsonb_array_length(p_embedding) < 16 or jsonb_array_length(p_embedding) > 2048
     or exists (select 1 from jsonb_array_elements(p_embedding) as el(v) where jsonb_typeof(el.v) <> 'number') then
    raise exception 'A valid face template is required' using errcode = '22023';
  end if;

  select e.id into v_employee_id from public.employee e
  where e.branch_id = v_branch_id and e.employee_code = trim(p_employee_code) and e.employment_status = 'active';
  if v_employee_id is null then return false; end if;

  -- Only right after this branch's tablet recorded a punch for this employee.
  if not exists (
    select 1 from public.branch_facial_attendance_punch p
    where p.branch_id = v_branch_id and p.employee_id = v_employee_id
      and p.attendance_date = v_today and p.recorded_at > now() - interval '3 minutes'
  ) then
    return false;
  end if;

  if exists (
    select 1 from public.branch_employee_face_sample
    where branch_id = v_branch_id and employee_id = v_employee_id and sample_date = v_today
  ) then
    return false;
  end if;

  -- Must still resemble one of the enrolled looks (stops slow drift toward another face).
  select max(private.face_cosine(p_embedding, t.embedding)) into v_best
  from public.branch_employee_face_template t
  where t.branch_id = v_branch_id and t.employee_id = v_employee_id
    and jsonb_array_length(t.embedding) = jsonb_array_length(p_embedding);
  if v_best is null or v_best < 0.5 then
    return false;
  end if;

  insert into public.branch_employee_face_sample (branch_id, employee_id, sample_date, embedding)
  values (v_branch_id, v_employee_id, v_today, p_embedding)
  on conflict do nothing;
  perform private.face_rebuild_learned(v_branch_id, v_employee_id);
  return true;
end;
$$;

-- Roster now also says how many days have been learned.
drop function public.attendance_tablet_roster(uuid);
create function public.attendance_tablet_roster(p_session_token uuid)
returns table (
  employee_code text, employee_name text, employee_position text, profile_count integer,
  enrolled_at timestamptz, learned_days integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch_id uuid := private.attendance_tablet_branch(p_session_token);
begin
  return query
  select e.employee_code, e.name, e.position,
    (select count(*)::integer from public.branch_employee_face_template t where t.employee_id = e.id and t.branch_id = e.branch_id),
    (select max(t.enrolled_at) from public.branch_employee_face_template t where t.employee_id = e.id and t.branch_id = e.branch_id),
    (select count(*)::integer from public.branch_employee_face_sample s where s.employee_id = e.id and s.branch_id = e.branch_id)
  from public.employee e
  where e.branch_id = v_branch_id and e.employment_status = 'active'
  order by e.name, e.employee_code;
end;
$$;

insert into private.device_scope_rpc (scope, rpc_name) values
  ('attendance', 'attendance_tablet_face_templates'),
  ('attendance', 'attendance_tablet_learn_face')
on conflict do nothing;

revoke all on function public.attendance_tablet_face_templates(uuid) from public, anon;
revoke all on function public.attendance_tablet_learn_face(uuid, text, jsonb) from public, anon;
revoke all on function public.attendance_tablet_roster(uuid) from public, anon;
grant execute on function public.attendance_tablet_face_templates(uuid) to authenticated;
grant execute on function public.attendance_tablet_learn_face(uuid, text, jsonb) to authenticated;
grant execute on function public.attendance_tablet_roster(uuid) to authenticated;
