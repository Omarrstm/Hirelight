import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/app-header";
import { MatchWorkspace } from "@/components/match/match-workspace";
import { JobId } from "@/lib/jobs/schema";
import { listPickableJobs, loadJobMatch, loadMatchProfile } from "./load";

type Search = Promise<{ job?: string | string[] }>;

export default function MatchPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<main className="flex-1 p-6 text-muted">Loading…</main>}>
      <MatchContent searchParams={searchParams} />
    </Suspense>
  );
}

async function MatchContent({ searchParams }: { searchParams: Search }) {
  await connection(); // per-user data: render at request time
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const raw = (await searchParams).job;
  const parsedId = JobId.safeParse(Array.isArray(raw) ? raw[0] : raw);
  const requestedId = parsedId.success ? parsedId.data : null;

  const [jobs, profile, { data: me }] = await Promise.all([
    listPickableJobs(supabase, user.id),
    loadMatchProfile(supabase),
    supabase.from("profiles").select("full_name").maybeSingle(),
  ]);
  const initial = ((me?.full_name as string | null)?.trim() || user.email || "?").charAt(0).toUpperCase();

  const selected = requestedId ? (jobs.find((j) => j.id === requestedId) ?? null) : null;
  const view = selected && profile ? await loadJobMatch(supabase, selected.id, profile) : null;

  return (
    <main className="box-border flex-1 px-4 pb-14 pt-5 sm:px-7">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-7">
        <AppHeader active="match" initial={initial} userId={user.id} />
        <MatchWorkspace
          key={selected?.id ?? "new"}
          jobs={jobs}
          selectedJobId={selected?.id ?? null}
          initialPost={selected?.post_text ?? ""}
          initialView={view}
          missingJob={raw !== undefined && !selected}
        />
      </div>
    </main>
  );
}
