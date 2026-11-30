-- Hirelight 0003_jobs_tracker
-- Application tracker: when a job entered its current column, plus length limits.

alter table public.jobs add column status_changed_at timestamptz not null default now();
update public.jobs set status_changed_at = updated_at;

-- The server owns this timestamp: it moves only when the status really changes,
-- and a client can't set it directly (on insert or update).
create or replace function public.jobs_track_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.status_changed_at = now();
  else
    new.status_changed_at = old.status_changed_at;
  end if;
  return new;
end $$;

create trigger jobs_track_status before insert or update on public.jobs
  for each row execute function public.jobs_track_status();

-- Same limits as src/lib/jobs/schema.ts
alter table public.jobs
  add constraint jobs_title_len   check (char_length(btrim(title)) between 1 and 200),
  add constraint jobs_company_len check (company is null or char_length(company) <= 200),
  add constraint jobs_post_len    check (post_text is null or char_length(post_text) <= 20000);

create index on public.jobs (user_id, status_changed_at desc);
