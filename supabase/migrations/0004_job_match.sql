-- Hirelight 0004_job_match
-- Job match: tailored bullets with an approval the export can trust, one transactional
-- save that re-checks every bullet against the stored profile, and a text-free log of
-- what the truth checker dropped.

-- ---------- tailored_bullets ----------
alter table public.tailored_bullets
  add column bullet_index smallint not null default 1 check (bullet_index >= 1),
  add column position     smallint not null default 0,
  add column edited       boolean  not null default false,
  -- Terms in a user-edited bullet that aren't in their profile (server-computed). Shown as a
  -- warning for as long as that text is stored; edits are never blocked.
  add column warnings     jsonb    not null default '[]'::jsonb check (jsonb_typeof(warnings) = 'array'),
  -- Exactly the text the user approved with "Use this". The export reads ONLY this column.
  add column accepted_text text,
  add constraint tailored_bullets_rewritten_len check (char_length(rewritten) between 1 and 600),
  -- An approval always refers to the text that is stored now.
  add constraint tailored_bullets_accepted_matches check (accepted_text is null or accepted_text = rewritten);
alter table public.tailored_bullets alter column bullet_index drop default;

create index on public.tailored_bullets (job_id, position);

-- Where a bullet came from never changes, and changing its text always withdraws the approval
-- and marks it edited, so "approved" can never point at text the user didn't see.
create or replace function public.tailored_bullets_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.job_id is distinct from old.job_id
     or new.experience_id is distinct from old.experience_id
     or new.bullet_index is distinct from old.bullet_index
     or new.original is distinct from old.original then
    raise exception 'a tailored bullet''s source cannot change' using errcode = '42501';
  end if;
  if new.rewritten is distinct from old.rewritten then
    new.edited = true;
    new.accepted_text = null;
  end if;
  return new;
end $$;

create trigger tailored_bullets_guard before update on public.tailored_bullets
  for each row execute function public.tailored_bullets_guard();

-- ---------- match_check_log ----------
-- One row per analysis: how many suggested bullets the truth checker dropped and why.
-- Counts and reason codes only: never CV text, job-post text or flagged words.
create table public.match_check_log (
  id               bigint generated always as identity primary key,
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  job_id           uuid references public.jobs(id) on delete set null,
  model            text not null check (char_length(model) <= 64),
  bullets_returned smallint not null check (bullets_returned >= 0),
  bullets_kept     smallint not null check (bullets_kept >= 0),
  skills_dropped   smallint not null check (skills_dropped >= 0),
  reason_counts    jsonb not null default '{}'::jsonb check (jsonb_typeof(reason_counts) = 'object'),
  created_at       timestamptz not null default now()
);
create index on public.match_check_log (created_at desc);
alter table public.match_check_log enable row level security;

create policy match_check_log_insert_own on public.match_check_log for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (job_id is null or job_id in (select id from public.jobs where user_id = (select auth.uid())))
  );
create policy match_check_log_read_own on public.match_check_log for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------- save_match ----------
-- Saves one analysis in ONE transaction: creates the job (p_job_id null) or updates it,
-- REPLACES its tailored bullets, and re-checks that every bullet's `original` is the
-- caller's stored bullet at that index. SECURITY INVOKER: RLS applies to every statement.
create or replace function public.save_match(
  p_job_id    uuid,
  p_job       jsonb,
  p_post_text text,
  p_score     integer,
  p_analysis  jsonb,
  p_bullets   jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_job_id uuid;
  v_b      jsonb;
  v_ord    bigint;
  v_stored text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if jsonb_typeof(p_bullets) is distinct from 'array'
     or jsonb_typeof(p_analysis) is distinct from 'object'
     or p_score is null or p_score not between 0 and 100 then
    raise exception 'invalid match payload' using errcode = '22023';
  end if;

  if p_job_id is null then
    insert into public.jobs (user_id, title, company, post_text, match_score, analysis, status)
    values (v_uid, btrim(p_job->>'title'), nullif(btrim(p_job->>'company'), ''), p_post_text,
            p_score, p_analysis, 'saved')
    returning id into v_job_id;
  else
    update public.jobs
       set match_score = p_score, analysis = p_analysis, post_text = p_post_text
     where id = p_job_id and user_id = v_uid
    returning id into v_job_id;
    if v_job_id is null then
      raise exception 'job not found' using errcode = 'P0002';
    end if;
  end if;

  -- Re-analysing replaces the previous results.
  delete from public.tailored_bullets where job_id = v_job_id;

  for v_b, v_ord in
    select e, o from jsonb_array_elements(p_bullets) with ordinality as t(e, o)
  loop
    select x.bullets[(v_b->>'bullet_index')::int] into v_stored
      from public.experiences x
      join public.profiles p on p.id = x.profile_id
     where x.id = (v_b->>'experience_id')::uuid and p.user_id = v_uid;
    if v_stored is null or v_stored is distinct from v_b->>'original' then
      raise exception 'a tailored bullet does not match your profile' using errcode = '22023';
    end if;
    insert into public.tailored_bullets (job_id, experience_id, bullet_index, position, original, rewritten)
    values (v_job_id, (v_b->>'experience_id')::uuid, (v_b->>'bullet_index')::smallint,
            (v_ord - 1)::smallint, v_stored, v_b->>'rewritten');
  end loop;

  return v_job_id;
end $$;

revoke all on function public.save_match(uuid, jsonb, text, integer, jsonb, jsonb) from public, anon;
grant execute on function public.save_match(uuid, jsonb, text, integer, jsonb, jsonb) to authenticated;
