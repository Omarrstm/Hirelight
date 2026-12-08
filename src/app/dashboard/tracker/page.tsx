import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/app-header";
import { TrackerBoard } from "@/components/tracker/tracker-board";
import { JobId } from "@/lib/jobs/schema";
import { safeTimeZone } from "@/lib/reminders/time";
import { listJobs } from "./load";

type Props = { searchParams: Promise<{ job?: string | string[] }> };

export default function TrackerPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<main className="flex-1 p-6 text-muted">Loading…</main>}>
      <TrackerContent searchParams={searchParams} />
    </Suspense>
  );
}

async function TrackerContent({ searchParams }: Props) {
  await connection(); // per-user data: render at request time
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [loaded, { data: profile }, params] = await Promise.all([
    listJobs(supabase, user.id),
    supabase.from("profiles").select("full_name, timezone").maybeSingle(),
    searchParams,
  ]);
  const initial = ((profile?.full_name as string | null)?.trim() || user.email || "?").charAt(0).toUpperCase();
  const openJob = JobId.safeParse(params.job);

  return (
    <main className="box-border flex-1 px-4 pb-14 pt-5 sm:px-7">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-7">
        <AppHeader active="tracker" initial={initial} userId={user.id} />
        {loaded ? (
          <TrackerBoard
            initial={loaded.jobs}
            serverNow={loaded.loadedAt}
            timeZone={safeTimeZone(profile?.timezone)}
            openJobId={openJob.success ? openJob.data : null}
          />
        ) : (
          <p role="alert" className="rounded-2xl bg-danger-bg px-4 py-3 text-sm font-medium text-danger-fg">
            We couldn&apos;t load your applications. Refresh the page to try again.
          </p>
        )}
      </div>
    </main>
  );
}
