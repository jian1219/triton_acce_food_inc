-- Phone face attendance works like Check face and the attendance tablet: the face is compared
-- with every active employee of the signed-in person's branch, and whoever it clearly matches is
-- timed in or out (at least 45% similar and 8 points ahead of the next closest person), whichever
-- account the phone is signed in to. Chosen by the owner on 2026-12-22, for all apps, the
-- Employee app included. The punch keeps who it was recorded on (recorded_by_auth_user_id) and
-- the audit names the phone's account.
-- The new app sends p_identify = true. Apps opened before this change leave it out and keep the
-- old rule (the signed-in person only), so they never show the wrong name.

alter table public.phone_face_attendance_attempt
  add column if not exists matched_employee_id uuid references public.employee (id) on delete set null;

drop function if exists public.phone_face_attendance_punch(jsonb, text, boolean);
create function public.phone_face_attendance_punch(p_embedding jsonb, p_photo_base64 text, p_retry boolean default false,
  p_identify boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee public.employee := private.phone_attendance_employee();
  v_setting public.phone_face_attendance_setting;
  v_today date := timezone('Asia/Manila', now())::date;
  v_now time := timezone('Asia/Manila', now())::time;
  v_own double precision;
  v_other double precision;
  v_ids uuid[];
  v_sims double precision[];
  v_target public.employee; -- whose attendance is recorded
  v_ok boolean;
  v_image bytea;
  v_admin_id uuid;
  v_mode text;
  v_result text;
  v_punch_id bigint;
begin
  select * into v_setting from public.phone_face_attendance_setting s where s.branch_id = v_employee.branch_id;
  if not coalesce(v_setting.enabled, false) then
    raise exception 'Phone face attendance is turned off for your branch. Use the attendance tablet.' using errcode = '42501';
  end if;
  if v_now < v_setting.start_time or v_now > v_setting.end_time then
    raise exception 'Phone face attendance works from % to % only.',
      to_char(v_setting.start_time, 'FMHH12:MI AM'), to_char(v_setting.end_time, 'FMHH12:MI AM') using errcode = '42501';
  end if;

  if jsonb_typeof(p_embedding) is distinct from 'array' or jsonb_array_length(p_embedding) <> 128
     or exists (select 1 from jsonb_array_elements(p_embedding) as el(v) where jsonb_typeof(el.v) <> 'number') then
    raise exception 'A valid face reading is required' using errcode = '22023';
  end if;

  begin
    v_image := decode(regexp_replace(coalesce(p_photo_base64, ''), '^data:image/[a-z]+;base64,', ''), 'base64');
  exception when others then
    raise exception 'The photo is not a valid image' using errcode = '22023';
  end;
  if length(v_image) < 500 or length(v_image) > 200000 or substring(v_image from 1 for 3) <> '\xffd8ff'::bytea then
    raise exception 'The photo must be a JPEG between 0.5 KB and 200 KB' using errcode = '22023';
  end if;

  if p_identify then
    -- Like Check face and the attendance tablet: the face is compared with every active employee
    -- of the branch (enrolled looks and learned look), and the closest one is recorded when they
    -- are at least 45% similar and 8 points ahead of the next closest person.
    select array_agg(x.employee_id order by x.s desc), array_agg(x.s order by x.s desc) into v_ids, v_sims
    from (
      select f.employee_id, max(private.face_cosine(p_embedding, f.embedding)) as s
      from (
        select t.employee_id, t.embedding from public.branch_employee_face_template t
        join public.employee e on e.id = t.employee_id and e.branch_id = t.branch_id and e.employment_status = 'active'
        where t.branch_id = v_employee.branch_id
        union all
        select l.employee_id, l.embedding from public.branch_employee_face_learned l
        join public.employee e on e.id = l.employee_id and e.branch_id = l.branch_id and e.employment_status = 'active'
        where l.branch_id = v_employee.branch_id
          and exists (select 1 from public.branch_employee_face_template t where t.employee_id = l.employee_id and t.branch_id = l.branch_id)
      ) f
      where jsonb_array_length(f.embedding) = 128
      group by f.employee_id
    ) x;
    if v_ids is null then
      raise exception 'No faces are enrolled in your branch yet. Ask your manager to enroll them.' using errcode = '22023';
    end if;
    v_own := v_sims[1];
    v_other := v_sims[2];
    v_ok := v_own >= 0.45 and (v_other is null or v_own - v_other >= 0.08);
    if v_ok then
      select * into v_target from public.employee e where e.id = v_ids[1];
    end if;
  else
    -- Apps opened before this change: the face must be the signed-in person's.
    if not exists (select 1 from public.branch_employee_face_template t
      where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id) then
      raise exception 'Your face is not enrolled yet. Ask your manager to enroll it on the attendance tablet.' using errcode = '22023';
    end if;
    select max(private.face_cosine(p_embedding, f.embedding)) into v_own
    from (
      select t.embedding from public.branch_employee_face_template t
      where t.employee_id = v_employee.id and t.branch_id = v_employee.branch_id
      union all
      select l.embedding from public.branch_employee_face_learned l
      where l.employee_id = v_employee.id and l.branch_id = v_employee.branch_id
    ) f
    where jsonb_array_length(f.embedding) = 128;
    select max(private.face_cosine(p_embedding, t.embedding)) into v_other
    from public.branch_employee_face_template t
    join public.employee e on e.id = t.employee_id and e.employment_status = 'active'
    where t.branch_id = v_employee.branch_id and t.employee_id <> v_employee.id
      and jsonb_array_length(t.embedding) = 128;
    v_ok := v_own is not null and v_own >= 0.45 and (v_other is null or v_own - v_other >= 0.05);
    if v_ok then v_target := v_employee; end if;
  end if;

  -- Every check is kept (scores only, no picture): employee_id is the signed-in person,
  -- matched_employee_id who was recorded, own/other the closest and next closest scores.
  insert into public.phone_face_attendance_attempt
    (employee_id, branch_id, own_similarity, other_similarity, matched, matched_employee_id)
  values (v_employee.id, v_employee.branch_id, v_own, v_other, coalesce(v_ok, false), v_target.id);
  -- No match is an answer, not an error: the phone keeps scanning and tries again.
  if not coalesce(v_ok, false) then
    if not p_retry then
      raise exception 'Your face did not match. Face the camera in good light, remove the mask or cap, and try again.' using errcode = '22023';
    end if;
    return jsonb_build_object('result', 'no_match',
      'similarity', round(coalesce(v_own, 0)::numeric, 4),
      'other_similarity', round(coalesce(v_other, 0)::numeric, 4),
      'needed', 0.45);
  end if;

  -- Punches are recorded under the branch's attendance login, like the tablet's.
  select ba.id into v_admin_id from public.branch_admin ba
  where ba.branch_id = v_employee.branch_id order by ba.created_at limit 1;
  if v_admin_id is null then
    raise exception 'Your branch has no attendance login yet. Ask the Super Admin.' using errcode = '22023';
  end if;

  -- Today must be in facial mode; set it when nobody chose a mode yet (as the tablet does).
  select m.mode into v_mode from public.branch_attendance_input_mode m
  where m.branch_id = v_employee.branch_id and m.attendance_date = v_today;
  if v_mode is null then
    insert into public.branch_attendance_input_mode (branch_id, attendance_date, mode, updated_by_branch_admin_id, updated_at)
    values (v_employee.branch_id, v_today, 'facial', v_admin_id, now())
    on conflict (branch_id, attendance_date) do nothing;
  elsif v_mode <> 'facial' then
    raise exception 'Today''s attendance is being entered by hand at your branch. Ask your Branch Admin.' using errcode = '22023';
  end if;

  v_result := private.facial_mark_attendance(v_employee.branch_id, v_admin_id, v_today, v_target.employee_code);

  if v_result not in ('already_recorded', 'invalid') then
    select p.id into v_punch_id from public.branch_facial_attendance_punch p
    where p.branch_id = v_employee.branch_id and p.employee_id = v_target.id and p.attendance_date = v_today
    order by p.punch_number desc limit 1;
    update public.branch_facial_attendance_punch
    set source = 'phone', recorded_by_auth_user_id = auth.uid()
    where id = v_punch_id;
    insert into public.branch_facial_punch_photo (punch_id, branch_id, employee_id, image_data, similarity)
    values (v_punch_id, v_employee.branch_id, v_target.id, v_image, round(v_own::numeric, 4))
    on conflict do nothing;
    perform private.audit('phone_face_attendance', v_target.id, v_target.name::text,
      jsonb_build_object('result', v_result, 'similarity', round(v_own::numeric, 3),
        'phone_of', v_employee.name::text, 'phone_of_employee_id', v_employee.id));
  end if;

  return jsonb_build_object('result', v_result, 'similarity', round(v_own::numeric, 4), 'recorded_at', now(),
    'employee_code', v_target.employee_code, 'employee_name', v_target.name);
end;
$$;
revoke all on function public.phone_face_attendance_punch(jsonb, text, boolean, boolean) from public, anon;
grant execute on function public.phone_face_attendance_punch(jsonb, text, boolean, boolean) to authenticated;
