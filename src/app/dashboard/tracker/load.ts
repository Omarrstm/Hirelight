import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { TRACKER_COLUMNS, type TrackerJob } from "@/lib/jobs/schema";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The signed-in user's jobs, newest move first. RLS scopes the query; the user_id filter is a second guard. */
export async function listJobs(supabase: Supabase, userId: string): Promise<{ jobs: TrackerJob[]; loadedAt: number } | null> {
  const loadedAt = Date.now();
  const { data, error } = await supabase
    .from("jobs")
    .select(TRACKER_COLUMNS)
    .eq("user_id", userId)
    .order("status_changed_at", { ascending: false });
  if (error) {
    console.error("listJobs failed", error);
    return null;
  }
  return { jobs: (data ?? []) as TrackerJob[], loadedAt };
}
