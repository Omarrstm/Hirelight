import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/app-header";
import { LetterWorkspace } from "@/components/letter/letter-workspace";
import { JobId } from "@/lib/jobs/schema";
import { LETTER_LANGS, LETTER_TONES, type LetterLang, type LetterTone } from "@/lib/letter/schema";
import { listPickableJobs } from "@/app/dashboard/match/load";
import { loadHighlights, loadLetterJob, loadLetterProfile, loadLetters } from "./load";

type Search = Promise<{ job?: string | string[]; lang?: string | string[]; tone?: string | string[] }>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function LetterPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<main className="flex-1 p-6 text-muted">Loading…</main>}>
      <LetterContent searchParams={searchParams} />
    </Suspense>
  );
}

async function LetterContent({ searchParams }: { searchParams: Search }) {
  await connection(); // per-user data: render at request time
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const sp = await searchParams;
  const parsedId = JobId.safeParse(first(sp.job));
  const jobId = parsedId.success ? parsedId.data : null;
  const lang: LetterLang = LETTER_LANGS.find((l) => l === first(sp.lang)) ?? "en";
  const tone: LetterTone = LETTER_TONES.find((t) => t === first(sp.tone)) ?? "warm";

  const [profile, job] = await Promise.all([loadLetterProfile(supabase), jobId ? loadLetterJob(supabase, jobId) : null]);
  const initial = (profile?.full_name?.trim() || user.email || "?").charAt(0).toUpperCase();

  let body: React.ReactNode;
  if (!job) {
    const jobs = await listPickableJobs(supabase, user.id);
    body = <JobPicker jobs={jobs} missing={sp.job !== undefined} />;
  } else {
    const [letters, highlights] = await Promise.all([loadLetters(supabase, job.id), loadHighlights(supabase, job.id)]);
    const companies = [...new Set((profile?.experiences ?? []).map((e) => e.company).filter(Boolean))];
    body = (
      <LetterWorkspace
        key={job.id}
        job={{ id: job.id, title: job.title, company: job.company, hasPost: job.postText.length >= 80 }}
        letters={letters}
        initialLang={lang}
        initialTone={tone}
        sender={{ name: profile?.full_name ?? null, email: profile?.email ?? null, location: profile?.location ?? null }}
        sources={{ companies, approved: highlights.length, gaps: job.missingSkills }}
      />
    );
  }

  return (
    <main className="box-border flex-1 px-4 pb-14 pt-5 sm:px-7">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-7">
        <AppHeader active="letter" initial={initial} userId={user.id} />
        {body}
      </div>
    </main>
  );
}

function JobPicker({ jobs, missing }: { jobs: Awaited<ReturnType<typeof listPickableJobs>>; missing: boolean }) {
  return (
    <>
      <div className="px-1 pt-2">
        <p className="text-[13px] font-semibold uppercase tracking-[0.4px] text-accent-text">Step 3 · Cover letter</p>
        <h1 className="mt-2 font-display text-4xl font-extrabold leading-[1.02] tracking-[-1.2px] text-ink sm:text-[52px] sm:tracking-[-1.6px]">
          Your voice.
          <br />
          <span className="text-accent-text">Three languages.</span>
        </h1>
      </div>
      <section aria-labelledby="pick-heading" className="flex flex-col gap-4 rounded-3xl bg-surface p-5 shadow-card sm:p-7">
        <h2 id="pick-heading" className="font-display text-2xl tracking-[-0.4px] text-ink">
          Which job is this letter for?
        </h2>
        {missing && (
          <p role="alert" className="rounded-xl bg-danger-bg px-3.5 py-2.5 text-sm text-danger-fg">
            That job no longer exists. Pick another one.
          </p>
        )}
        {jobs.length === 0 ? (
          <p className="text-sm text-muted">
            A letter is written for a saved job.{" "}
            <Link href="/dashboard/match" className="font-semibold text-accent-text">
              Analyse a job post
            </Link>{" "}
            and save it to your tracker first.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {jobs.map((j) => {
              const ready = (j.post_text ?? "").trim().length >= 80;
              return (
                <li key={j.id}>
                  {ready ? (
                    <Link
                      href={`/dashboard/letter?job=${j.id}`}
                      className="flex min-h-14 flex-col justify-center rounded-2xl border border-line bg-sunken px-4 py-3 hover:border-accent hover:bg-tint-soft"
                    >
                      <span className="font-semibold text-ink">{j.title}</span>
                      {j.company && <span className="text-sm text-muted">{j.company}</span>}
                    </Link>
                  ) : (
                    <div className="flex min-h-14 flex-col justify-center rounded-2xl border border-dashed border-line px-4 py-3">
                      <span className="font-semibold text-faint">{j.title}</span>
                      <span className="text-sm text-muted">
                        No job post yet.{" "}
                        <Link href={`/dashboard/match?job=${j.id}`} className="font-semibold text-accent-text">
                          Add it on Job match
                        </Link>
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
