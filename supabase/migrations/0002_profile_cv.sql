-- Hirelight 0002_profile_cv
-- CV upload -> editable profile: date precision, experience order, and one
-- transactional save that RLS still applies to.

-- ---------- experiences: order + date precision ----------
-- A CV that says "2019" must not become "January 2019". Year-only dates are stored
-- as Jan 1 with precision 'year'; month dates as the 1st with precision 'month'.
alter table public.experiences
  add column position        smallint not null default 0,
  add column start_precision text check (start_precision in ('year','month')),
  add column end_precision   text check (end_precision in ('year','month'));

update public.experiences set start_precision = 'month' where start_date is not null and start_precision is null;
update public.experiences set end_precision   = 'month' where end_date   is not null and end_precision   is null;

alter table public.experiences
  -- precision is set exactly when the date is
  add constraint experiences_start_precision_ck check ((start_date is null) = (start_precision is null)),
  add constraint experiences_end_precision_ck   check ((end_date   is null) = (end_precision   is null)),
  -- the stored value carries no invented day/month
  add constraint experiences_start_shape_ck check (
    start_date is null or (extract(day from start_date) = 1
      and (start_precision = 'month' or extract(month from start_date) = 1))),
  add constraint experiences_end_shape_ck check (
    end_date is null or (extract(day from end_date) = 1
      and (end_precision = 'month' or extract(month from end_date) = 1)));

-- The 0001 check (end_date >= start_date) is wrong for year precision: "Mar 2021 – 2021"
-- is valid but stores end = 2021-01-01 < start = 2021-03-01. Compare the END of the
-- end period instead.
-- It was unnamed in 0001, so find it by its definition rather than guess the name.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.experiences'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) like '%end_date >= start_date%'
  loop
    execute format('alter table public.experiences drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.experiences add constraint experiences_dates_order_ck check (
  end_date is null or start_date is null or
  (end_date + case when end_precision = 'year' then interval '1 year' else interval '1 month' end
            - interval '1 day') >= start_date
);

create index on public.experiences (profile_id, position);

-- ---------- save_profile ----------
-- Saves the whole profile form in ONE transaction: profile fields, cv_path,
-- experiences (update by id / insert new / delete missing) and skills.
-- SECURITY INVOKER: runs as the caller, so every statement is checked by RLS.
-- Deleting an experience cascades to its tailored_bullets (the UI warns first).
create or replace function public.save_profile(p_profile jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_uid        uuid := (select auth.uid());
  v_profile_id uuid;
  v_cv_path    text := nullif(p_profile->>'cv_path', '');
  v_keep_ids   uuid[];
  v_exp        jsonb;
  v_ord        bigint;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if jsonb_typeof(p_profile) is distinct from 'object'
     or jsonb_typeof(p_profile->'experiences') is distinct from 'array'
     or jsonb_typeof(p_profile->'skills') is distinct from 'array'
     or jsonb_typeof(p_profile->'languages') is distinct from 'array' then
    raise exception 'invalid profile payload' using errcode = '22023';
  end if;
  -- A CV path must point inside the caller's own folder.
  if v_cv_path is not null and v_cv_path not like v_uid::text || '/%' then
    raise exception 'cv_path must be inside your own folder' using errcode = '42501';
  end if;

  update public.profiles set
    full_name = nullif(p_profile->>'full_name', ''),
    headline  = nullif(p_profile->>'headline', ''),
    email     = nullif(p_profile->>'email', ''),
    location  = nullif(p_profile->>'location', ''),
    languages = coalesce(array(select jsonb_array_elements_text(p_profile->'languages')), '{}'),
    cv_path   = v_cv_path
  where user_id = v_uid
  returning id into v_profile_id;
  if v_profile_id is null then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;

  -- Experiences that keep their id are updated; everything else of this profile goes.
  select coalesce(array_agg((e->>'id')::uuid), '{}') into v_keep_ids
    from jsonb_array_elements(p_profile->'experiences') e
   where e ? 'id' and e->>'id' is not null;

  delete from public.experiences
   where profile_id = v_profile_id and not (id = any (v_keep_ids));

  for v_exp, v_ord in
    select e, o from jsonb_array_elements(p_profile->'experiences') with ordinality as t(e, o)
  loop
    if v_exp ? 'id' and v_exp->>'id' is not null then
      update public.experiences set
        position        = (v_ord - 1)::smallint,
        role            = v_exp->>'role',
        company         = v_exp->>'company',
        start_date      = (v_exp->>'start_date')::date,
        start_precision = v_exp->>'start_precision',
        end_date        = (v_exp->>'end_date')::date,
        end_precision   = v_exp->>'end_precision',
        bullets         = coalesce(array(select jsonb_array_elements_text(v_exp->'bullets')), '{}')
      where id = (v_exp->>'id')::uuid and profile_id = v_profile_id;
      if not found then
        raise exception 'unknown experience id' using errcode = 'P0002';
      end if;
    else
      insert into public.experiences
        (profile_id, position, role, company, start_date, start_precision, end_date, end_precision, bullets)
      values
        (v_profile_id, (v_ord - 1)::smallint, v_exp->>'role', v_exp->>'company',
         (v_exp->>'start_date')::date, v_exp->>'start_precision',
         (v_exp->>'end_date')::date, v_exp->>'end_precision',
         coalesce(array(select jsonb_array_elements_text(v_exp->'bullets')), '{}'));
    end if;
  end loop;

  delete from public.skills where profile_id = v_profile_id;
  insert into public.skills (profile_id, name)
  select distinct on (lower(s)) v_profile_id, s
    from jsonb_array_elements_text(p_profile->'skills') s
   where btrim(s) <> '';
end $$;

revoke all on function public.save_profile(jsonb) from public, anon;
grant execute on function public.save_profile(jsonb) to authenticated;
