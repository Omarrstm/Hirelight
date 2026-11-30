-- Hirelight 0001_init
-- Every table has RLS: a user only sees their own rows.

-- ---------- helpers ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

-- ---------- profiles ----------
create table public.profiles (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null unique references auth.users(id) on delete cascade,
  full_name  text,
  headline   text,
  email      text,
  location   text,
  languages  text[] not null default '{}',
  cv_path    text,                       -- storage path in bucket "cvs": {user_id}/{file}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- auto-create a profile on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, email, full_name)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- experiences ----------
create table public.experiences (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role       text not null,
  company    text not null,
  start_date date,
  end_date   date,                       -- null = current
  bullets    text[] not null default '{}',
  created_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index on public.experiences (profile_id);

-- ---------- skills ----------
create table public.skills (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  name       text not null,
  unique (profile_id, name)
);

-- ---------- jobs ----------
create table public.jobs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null,
  company     text,
  post_text   text,
  match_score smallint check (match_score between 0 and 100),
  analysis    jsonb not null default '{"matched_skills": [], "missing_skills": []}'::jsonb
              check (
                jsonb_typeof(analysis) = 'object'
                and jsonb_typeof(analysis->'matched_skills') = 'array'
                and jsonb_typeof(analysis->'missing_skills') = 'array'
              ),
  status      text not null default 'saved'
              check (status in ('saved','applied','interview','offer','rejected')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.jobs (user_id, status);
create trigger jobs_updated before update on public.jobs
  for each row execute function public.set_updated_at();

-- ---------- tailored_bullets ----------
-- experience_id is NOT NULL: every rewritten bullet must name its source experience.
create table public.tailored_bullets (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.jobs(id) on delete cascade,
  experience_id uuid not null references public.experiences(id) on delete cascade,
  original      text not null,
  rewritten     text not null,
  created_at    timestamptz not null default now()
);
create index on public.tailored_bullets (job_id);
create index on public.tailored_bullets (experience_id);

-- ---------- cover_letters ----------
create table public.cover_letters (
  id         uuid primary key default gen_random_uuid(),
  job_id     uuid not null references public.jobs(id) on delete cascade,
  language   text not null check (language in ('en','tr','ar')),
  tone       text not null check (tone in ('formal','warm','direct')),
  body       text not null,
  created_at timestamptz not null default now(),
  unique (job_id, language, tone)        -- regenerating = upsert
);

-- ---------- ai_usage + reservations (monthly spending cap) ----------
-- ai_usage.cost_cents = settled spend + still-open reservations.
-- Clients can only READ these tables; writes go through the service_role-only functions below.
create table public.ai_usage (
  user_id    uuid not null references auth.users(id) on delete cascade,
  month      date not null,              -- first day of month, UTC
  cost_cents numeric(12,4) not null default 0 check (cost_cents >= 0),
  primary key (user_id, month)
);

create table public.ai_reservations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  month           date not null,
  estimate_cents  numeric(12,4) not null check (estimate_cents >= 0),
  settled_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index on public.ai_reservations (user_id, created_at);

-- Server-side settings. RLS is enabled with NO policies, so clients can't read or
-- change it; only service_role and the security-definer functions below can.
-- Change the cap with:  update public.app_config set value = '500' where key = 'ai_monthly_limit_cents';
create table public.app_config (
  key   text primary key,
  value text not null
);
insert into public.app_config (key, value) values ('ai_monthly_limit_cents', '300');

-- Step 1 (before the Claude call): atomically reserve the call's MAX cost.
-- One conditional upsert = race-safe: parallel requests serialize on the row lock
-- and the later ones fail when usage + estimate would exceed the limit.
-- Returns the reservation id, or NULL if the cap would be exceeded.
-- Callable by service_role ONLY (see grants below): the server passes the verified user id.
create or replace function public.reserve_ai_usage(p_user_id uuid, p_estimate_cents numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_limit numeric;
  v_id    uuid;
begin
  if p_user_id is null or p_estimate_cents is null or p_estimate_cents < 0 then
    raise exception 'invalid input';
  end if;

  select value::numeric into v_limit
    from public.app_config where key = 'ai_monthly_limit_cents';
  if v_limit is null then raise exception 'ai_monthly_limit_cents is not configured'; end if;

  if p_estimate_cents > v_limit then return null; end if;

  insert into public.ai_usage (user_id, month, cost_cents)
  values (p_user_id, v_month, p_estimate_cents)
  on conflict (user_id, month) do update
    set cost_cents = public.ai_usage.cost_cents + excluded.cost_cents
    where public.ai_usage.cost_cents + excluded.cost_cents <= v_limit;

  if not found then return null; end if;   -- conditional update rejected: over the cap

  insert into public.ai_reservations (user_id, month, estimate_cents)
  values (p_user_id, v_month, p_estimate_cents)
  returning id into v_id;
  return v_id;
end $$;

-- Step 2 (after the call): replace the estimate with the actual cost.
-- One-shot per reservation; actual can never exceed the reserved estimate.
-- Callable by service_role ONLY.
create or replace function public.settle_ai_usage(p_user_id uuid, p_reservation_id uuid, p_actual_cents numeric)
returns numeric language plpgsql security definer set search_path = '' as $$
declare
  v_res   public.ai_reservations;
  v_total numeric;
begin
  if p_user_id is null then raise exception 'invalid input'; end if;
  if p_actual_cents is null or p_actual_cents < 0 then raise exception 'invalid amount'; end if;

  select * into v_res from public.ai_reservations
   where id = p_reservation_id and user_id = p_user_id and settled_at is null
   for update;
  if not found then raise exception 'unknown or already settled reservation'; end if;

  update public.ai_reservations set settled_at = now() where id = v_res.id;

  update public.ai_usage
     set cost_cents = greatest(0, cost_cents - v_res.estimate_cents + least(p_actual_cents, v_res.estimate_cents))
   where user_id = v_res.user_id and month = v_res.month
   returning cost_cents into v_total;
  return v_total;
end $$;

-- Lock the functions down. Supabase grants EXECUTE to anon/authenticated by default
-- on new public functions, so revoke from them explicitly (not just from PUBLIC).
revoke all on function public.reserve_ai_usage(uuid, numeric)       from public, anon, authenticated;
revoke all on function public.settle_ai_usage(uuid, uuid, numeric)  from public, anon, authenticated;
grant execute on function public.reserve_ai_usage(uuid, numeric)      to service_role;
grant execute on function public.settle_ai_usage(uuid, uuid, numeric) to service_role;

-- Defense in depth: clients may only SELECT these tables (RLS policies below);
-- also strip write privileges and all access to app_config.
revoke insert, update, delete, truncate on public.ai_usage        from anon, authenticated;
revoke insert, update, delete, truncate on public.ai_reservations from anon, authenticated;
revoke all on public.app_config from anon, authenticated;

-- ---------- storage bucket ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cvs', 'cvs', false, 5242880,
        array['application/pdf',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

-- ====================== RLS ======================
alter table public.profiles         enable row level security;
alter table public.experiences      enable row level security;
alter table public.skills           enable row level security;
alter table public.jobs             enable row level security;
alter table public.tailored_bullets enable row level security;
alter table public.cover_letters    enable row level security;
alter table public.ai_usage         enable row level security;
alter table public.ai_reservations  enable row level security;
alter table public.app_config       enable row level security;   -- no policies: service_role only

create policy profiles_own on public.profiles for all to authenticated
  using      (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy experiences_own on public.experiences for all to authenticated
  using      (profile_id in (select id from public.profiles where user_id = (select auth.uid())))
  with check (profile_id in (select id from public.profiles where user_id = (select auth.uid())));

create policy skills_own on public.skills for all to authenticated
  using      (profile_id in (select id from public.profiles where user_id = (select auth.uid())))
  with check (profile_id in (select id from public.profiles where user_id = (select auth.uid())));

create policy jobs_own on public.jobs for all to authenticated
  using      (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- BOTH the job and the source experience must belong to the caller
create policy tailored_bullets_own on public.tailored_bullets for all to authenticated
  using (
    job_id in (select id from public.jobs where user_id = (select auth.uid()))
  )
  with check (
    job_id in (select id from public.jobs where user_id = (select auth.uid()))
    and experience_id in (
      select e.id from public.experiences e
      join public.profiles p on p.id = e.profile_id
      where p.user_id = (select auth.uid()))
  );

create policy cover_letters_own on public.cover_letters for all to authenticated
  using      (job_id in (select id from public.jobs where user_id = (select auth.uid())))
  with check (job_id in (select id from public.jobs where user_id = (select auth.uid())));

-- read-only for owners: no insert/update/delete policies exist
create policy ai_usage_read_own on public.ai_usage for select to authenticated
  using (user_id = (select auth.uid()));
create policy ai_reservations_read_own on public.ai_reservations for select to authenticated
  using (user_id = (select auth.uid()));

-- storage "cvs": files live at {user_id}/{filename}
create policy cvs_select_own on storage.objects for select to authenticated
  using (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy cvs_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy cvs_update_own on storage.objects for update to authenticated
  using      (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy cvs_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);
