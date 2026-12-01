-- Hirelight 0006_export_limit
-- PDF export renders with headless Chromium (about 1-2 s of server time each), so it gets a
-- per-user hourly limit. The limit lives in app_config (key export_hourly_limit, default 30).
-- Change it with:  update public.app_config set value = '60' where key = 'export_hourly_limit';

insert into public.app_config (key, value) values ('export_hourly_limit', '30')
on conflict (key) do nothing;

-- One row per export that was allowed. No document text: only what kind and when.
create table public.export_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('cv', 'letter')),
  created_at timestamptz not null default now()
);
create index on public.export_log (user_id, created_at desc);

alter table public.export_log enable row level security;
-- Owners may read their own rows. There are no write policies: rows are only written
-- by claim_export() below, so a client can't clear its own history.
create policy export_log_read_own on public.export_log for select to authenticated
  using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.export_log from anon, authenticated;

-- Claims one export slot for the CALLER (auth.uid(), never a parameter). Returns true if
-- allowed (and records it), false if the hourly limit is reached.
-- A per-user transaction lock serializes parallel calls, so they can't overshoot the limit.
-- SECURITY DEFINER only so it can read app_config and write export_log; it acts on the
-- caller's own rows only.
create or replace function public.claim_export(p_kind text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_limit integer;
  v_used  integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('cv', 'letter') then
    raise exception 'invalid export kind' using errcode = '22023';
  end if;

  select value::integer into v_limit from public.app_config where key = 'export_hourly_limit';
  if v_limit is null then raise exception 'export_hourly_limit is not configured'; end if;

  perform pg_advisory_xact_lock(hashtextextended('export:' || v_uid::text, 0));

  -- keep the table small: nothing older than a day is ever needed
  delete from public.export_log where user_id = v_uid and created_at < now() - interval '1 day';

  select count(*) into v_used from public.export_log
   where user_id = v_uid and created_at > now() - interval '1 hour';
  if v_used >= v_limit then return false; end if;

  insert into public.export_log (user_id, kind) values (v_uid, p_kind);
  return true;
end $$;

revoke all on function public.claim_export(text) from public, anon;
grant execute on function public.claim_export(text) to authenticated;
