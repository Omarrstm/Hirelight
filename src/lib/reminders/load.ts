import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { REMINDER_STATUSES } from "@/lib/jobs/schema";
import { INTERVIEW_WINDOW_MS, selectReminders, type ReminderItem, type ReminderJob } from "./badge";
import { safeTimeZone, todayIn } from "./time";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const REMINDER_COLUMNS = "id, title, company, status, follow_up_on, interview_at, interview_dismissed_at";

/** The user's saved zone as stored (null until the browser has reported it). */
export async function loadSavedTimeZone(supabase: Supabase, userId: string): Promise<string | null> {
  const { data, error } = await supabase.from("profiles").select("timezone").eq("user_id", userId).maybeSingle();
  if (error) console.error("loadSavedTimeZone failed", error);
  return (data?.timezone as string | null | undefined) ?? null;
}

/**
 * PostgREST filter for "due follow-up OR interview in the next 48 h, not dismissed".
 * Values are quoted so the timestamps' ':' and '.' can't be misread.
 */
export function reminderFilter(today: string, now: number): string {
  const from = new Date(now).toISOString();
  const until = new Date(now + INTERVIEW_WINDOW_MS).toISOString();
  return `follow_up_on.lte."${today}",and(interview_at.gte."${from}",interview_at.lte."${until}",interview_dismissed_at.is.null)`;
}

/** The bell's items for the signed-in user. RLS scopes the query; the user_id filter is a second guard. */
export async function loadReminders(
  supabase: Supabase,
  userId: string,
  timeZone: string | null,
  now: number = Date.now(),
): Promise<ReminderItem[] | null> {
  const tz = safeTimeZone(timeZone);
  const { data, error } = await supabase
    .from("jobs")
    .select(REMINDER_COLUMNS)
    .eq("user_id", userId)
    .in("status", [...REMINDER_STATUSES])
    .or(reminderFilter(todayIn(tz, now), now))
    .limit(100);
  if (error) {
    console.error("loadReminders failed", error);
    return null;
  }
  // The same rules again in code: the query narrows, selectReminders decides and labels.
  return selectReminders((data ?? []) as ReminderJob[], tz, now);
}
