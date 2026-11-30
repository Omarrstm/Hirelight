import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/app-header";
import { TrackerBoard } from "@/components/tracker/tracker-board";
import { listJobs } from "./load";

export default function TrackerPage() {
  return (
    <Suspense fallback={<main className="flex-1 p-6 text-muted">Loading…</main>}>
      <TrackerContent />
    </Suspense>
  );
}

async function TrackerContent() {
  await connection(); // per-user data: render at request time
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [loaded, { data: profile }] = await Promise.all([
    listJobs(supabase, user.id),
    supabase.from("profiles").select("full_name").maybeSingle(),
  ]);
  const initial = ((profile?.full_name as string | null)?.trim() || user.email || "?").charAt(0).toUpperCase();

  return (
    <main className="box-border flex-1 px-4 pb-14 pt-5 sm:px-7">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-7">
        <AppHeader active="tracker" initial={initial} />
        {loaded ? (
          <TrackerBoard initial={loaded.jobs} serverNow={loaded.loadedAt} />
        ) : (
          <p role="alert" className="rounded-2xl bg-danger-bg px-4 py-3 text-sm font-medium text-danger-fg">
            We couldn&apos;t load your applications. Refresh the page to try again.
          </p>
        )}
      </div>
    </main>
  );
}
