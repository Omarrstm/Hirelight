-- Hirelight 0008_extension
-- "Save to Hirelight" browser extension: the job's link and location, personal extension
-- tokens, and one service_role-only function that saves a job for a token's owner.
-- Limits live in app_config:
--   update public.app_config set value = '120' where key = 'extension_hourly_limit';
--   update public.app_config set value = '10'  where key = 'extension_max_tokens';

-- ---------- jobs: where the post came from ----------
-- url is stored normalized (src/lib/jobs/normalize-url.ts), so the same post saved twice
-- has the same url. The unique index makes the duplicate check race-safe.
alter table public.jobs
  add column url      text,
  add column location text,
  add constraint jobs_url_len      check (url is null or (char_length(url) <= 2048 and url ~ '^https?://')),
  add constraint jobs_location_len check (location is null or char_length(location) <= 200);
create unique index jobs_user_url_key on public.jobs (user_id, url) where url is not null;

-- ---------- settings ----------
insert into public.app_config (key, value) values
  ('extension_hourly_limit', '60'),
  ('extension_max_tokens', '5')
on conflict (key) do nothing;

-- ---------- extension_tokens ----------
-- The raw token ("hle_" + 43 base64url chars, 256 random bits) is shown to the user once and
-- never stored. token_hash is its SHA-256 (hex). prefix ("hle_ab12") only helps the user
-- tell tokens apart.
create table public.extension_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  token_hash   text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  prefix       text not null check (prefix ~ '^hle_[A-Za-z0-9_-]{4}$'),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index on public.extension_tokens (user_id, created_at desc);

alter table public.extension_tokens enable row level security;
-- Owners may read their own rows, but not token_hash (column grant below). No write
-- policies or grants: rows change only through the functions below.
create policy extension_tokens_read_own on public.extension_tokens for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.extension_tokens from anon, authenticated;
grant select (id, user_id, name, prefix, created_at, last_used_at, revoked_at)
  on public.extension_tokens to authenticated;

-- ---------- extension_log (hourly limit) ----------
-- One row per authenticated save attempt. No job data: only who and when.
create table public.extension_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.extension_log (user_id, created_at desc);
alter table public.extension_log enable row level security;   -- no policies: functions only
revoke all on public.extension_log from anon, authenticated;

-- ---------- create / revoke (signed-in user, own rows only) ----------
-- The server action generates the token and sends only its hash. Acts for auth.uid(), never
-- a parameter. Raises 'token_limit' when the user already has the maximum active tokens.
create or replace function public.create_extension_token(p_name text, p_hash text, p_prefix text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_max    integer;
  v_active integer;
  v_id     uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select value::integer into v_max from public.app_config where key = 'extension_max_tokens';
  if v_max is null then raise exception 'extension_max_tokens is not configured'; end if;

  perform pg_advisory_xact_lock(hashtextextended('extension-tokens:' || v_uid::text, 0));

  select count(*) into v_active from public.extension_tokens
   where user_id = v_uid and revoked_at is null;
  if v_active >= v_max then
    raise exception 'token_limit' using errcode = 'P0001';
  end if;

  insert into public.extension_tokens (user_id, name, token_hash, prefix)
  values (v_uid, btrim(p_name), p_hash, p_prefix)
  returning id into v_id;
  return v_id;
end $$;

-- True if one of the caller's active tokens was revoked; false if there was none to revoke.
create or replace function public.revoke_extension_token(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  update public.extension_tokens set revoked_at = now()
   where id = p_id and user_id = v_uid and revoked_at is null;
  return found;
end $$;

revoke all on function public.create_extension_token(text, text, text) from public, anon;
revoke all on function public.revoke_extension_token(uuid)             from public, anon;
grant execute on function public.create_extension_token(text, text, text) to authenticated;
grant execute on function public.revoke_extension_token(uuid)             to authenticated;

-- ---------- save a job from the extension (service_role ONLY) ----------
-- Called by POST /api/extension/jobs after it has validated and normalized the fields.
-- The job always belongs to the token's owner; no user id is ever passed in.
-- Returns {"status": "invalid_token" | "rate_limited" | "duplicate" | "created", "job_id"?}.
create or replace function public.extension_save_job(
  p_token_hash text, p_title text, p_company text, p_location text, p_url text, p_post_text text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tok   public.extension_tokens;
  v_limit integer;
  v_used  integer;
  v_job   uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  select * into v_tok from public.extension_tokens
   where token_hash = p_token_hash and revoked_at is null;
  if not found then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  select value::integer into v_limit from public.app_config where key = 'extension_hourly_limit';
  if v_limit is null then raise exception 'extension_hourly_limit is not configured'; end if;

  -- serialize this user's saves: the limit can't be overshot and duplicates can't race
  perform pg_advisory_xact_lock(hashtextextended('extension:' || v_tok.user_id::text, 0));

  update public.extension_tokens set last_used_at = now() where id = v_tok.id;

  delete from public.extension_log where user_id = v_tok.user_id and created_at < now() - interval '1 day';
  select count(*) into v_used from public.extension_log
   where user_id = v_tok.user_id and created_at > now() - interval '1 hour';
  if v_used >= v_limit then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  insert into public.extension_log (user_id) values (v_tok.user_id);

  if p_url is not null then
    select id into v_job from public.jobs where user_id = v_tok.user_id and url = p_url;
    if found then
      return jsonb_build_object('status', 'duplicate', 'job_id', v_job);
    end if;
  end if;

  begin
    insert into public.jobs (user_id, title, company, location, url, post_text, status)
    values (v_tok.user_id, btrim(p_title), p_company, p_location, p_url, p_post_text, 'saved')
    returning id into v_job;
  exception when unique_violation then
    -- the same link was saved from the app at the same moment
    select id into v_job from public.jobs where user_id = v_tok.user_id and url = p_url;
    return jsonb_build_object('status', 'duplicate', 'job_id', v_job);
  end;
  return jsonb_build_object('status', 'created', 'job_id', v_job);
end $$;

revoke all on function public.extension_save_job(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.extension_save_job(text, text, text, text, text, text) to service_role;
