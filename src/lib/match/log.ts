import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { MatchCheckStats } from "./schema";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Records how strict the truth checker was for one analysis, to tune it later.
 * Counts and reason codes ONLY: no CV text, job-post text or flagged words.
 * Never throws: a failed log must not fail the analysis.
 */
export async function logMatchCheck(
  supabase: Supabase,
  entry: { jobId: string | null; model: string; stats: MatchCheckStats },
): Promise<void> {
  const row = {
    job_id: entry.jobId,
    model: entry.model,
    bullets_returned: entry.stats.bullets_returned,
    bullets_kept: entry.stats.bullets_kept,
    skills_dropped: entry.stats.skills_dropped,
    reason_counts: entry.stats.reason_counts,
  };
  console.info("match.verify", JSON.stringify(row));
  try {
    const { error } = await supabase.from("match_check_log").insert(row);
    if (error) console.error("match_check_log insert failed", error.code);
  } catch (err) {
    console.error("match_check_log insert failed", err instanceof Error ? err.name : "unknown");
  }
}
