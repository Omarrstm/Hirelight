-- Hirelight 0007_reminders
-- Follow-up and interview reminders (in-app). RLS is unchanged: jobs_own and
-- profiles_own already cover the new columns.

-- interview_at: a moment (stored UTC, shown in the user's time zone).
-- follow_up_on: a calendar day ("follow up on Tuesday"), so a plain date.
-- interview_dismissed_at: "Done" in the bell; cleared when the interview time changes.
alter table public.jobs
  add column interview_at           timestamptz,
  add column follow_up_on           date,
  add column interview_dismissed_at timestamptz,
  add constraint jobs_follow_up_range check (follow_up_on is null or follow_up_on between '2000-01-01' and '2100-12-31'),
  add constraint jobs_interview_range check (interview_at is null or (interview_at >= '2000-01-01' and interview_at < '2101-01-01'));

-- A new interview time brings its reminder back.
create or replace function public.jobs_reset_interview_dismissed()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.interview_at is distinct from old.interview_at then
    new.interview_dismissed_at = null;
  end if;
  return new;
end $$;

create trigger jobs_reset_interview_dismissed before update on public.jobs
  for each row execute function public.jobs_reset_interview_dismissed();

-- The user's IANA time zone (e.g. Asia/Beirut), saved from the browser.
-- Validated in the server action; the DB only bounds the length.
alter table public.profiles add column timezone text
  check (timezone is null or char_length(timezone) between 1 and 64);

create index on public.jobs (user_id, follow_up_on) where follow_up_on is not null;
create index on public.jobs (user_id, interview_at) where interview_at is not null;
