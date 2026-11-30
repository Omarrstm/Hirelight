-- Hirelight 0005_cover_letters
-- Cover letters: one row per (job, language, tone) (the 0001 unique key), regenerate = upsert.
-- RLS is the 0001 policy cover_letters_own (only letters on your own jobs, for every command).

alter table public.cover_letters
  -- The user changed the text since it was generated. Regenerating asks first.
  add column edited     boolean not null default false,
  -- Terms in a user-edited letter that aren't in their profile (server-computed). A warning only.
  add column warnings   jsonb not null default '[]'::jsonb check (jsonb_typeof(warnings) = 'array'),
  -- Sentences the truth checker removed from the generated letter, with the flagged terms.
  add column dropped    jsonb not null default '[]'::jsonb check (jsonb_typeof(dropped) = 'array'),
  add column model      text  not null default 'unknown' check (char_length(model) <= 64),
  add column updated_at timestamptz not null default now(),
  add constraint cover_letters_body_len check (char_length(body) between 1 and 8000);

create trigger cover_letters_updated before update on public.cover_letters
  for each row execute function public.set_updated_at();

-- A letter always belongs to the job, language and tone it was written for.
create or replace function public.cover_letters_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.job_id is distinct from old.job_id
     or new.language is distinct from old.language
     or new.tone is distinct from old.tone then
    raise exception 'a cover letter''s job, language and tone cannot change' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger cover_letters_guard before update on public.cover_letters
  for each row execute function public.cover_letters_guard();
