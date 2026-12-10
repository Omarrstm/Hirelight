"use server";

import { createClient } from "@/lib/supabase/server";
import { JobId, JobInput, JobPatch, JobStatus, TRACKER_COLUMNS, firstIssue, type TrackerJob } from "@/lib/jobs/schema";
import { SNOOZE_DAYS } from "@/lib/reminders/badge";
import { loadSavedTimeZone } from "@/lib/reminders/load";
import { addDays, safeTimeZone, todayIn } from "@/lib/reminders/time";

export type JobResult = { ok: true; job: TrackerJob } | { ok: false; message: string };
export type DeleteResult = { ok: true } | { ok: false; message: string };

const EXPIRED = "Your session has expired. Please log in again.";
const NOT_FOUND = "This job no longer exists. Refresh the page.";

async function session() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function createJob(input: unknown): Promise<JobResult> {
  const parsed = JobInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const { data, error } = await supabase
    .from("jobs")
    .insert({ ...parsed.data, user_id: user.id, status: "saved" })
    .select(TRACKER_COLUMNS)
    .single();
  if (error || !data) {
    console.error("createJob failed", error);
    return { ok: false, message: "We couldn't add this job. Please try again." };
  }
  return { ok: true, job: data as TrackerJob };
}

/** Shared by the side panel (any fields) and the board (status only). */
async function patchJob(id: unknown, patch: unknown, failMessage: string): Promise<JobResult> {
  const parsedId = JobId.safeParse(id);
  if (!parsedId.success) return { ok: false, message: NOT_FOUND };
  const parsed = JobPatch.safeParse(patch);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };
  return writeJob(supabase, user.id, parsedId.data, parsed.data, failMessage);
}

/** Update one of the user's jobs with already-validated values. */
async function writeJob(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  id: string,
  values: Record<string, unknown>,
  failMessage: string,
): Promise<JobResult> {
  const { data, error } = await supabase
    .from("jobs")
    .update(values)
    .eq("id", id)
    .eq("user_id", userId)
    .select(TRACKER_COLUMNS)
    .maybeSingle();
  if (error) {
    // jobs_user_url_key: one job per link
    if (error.code === "23505") return { ok: false, message: "Another job in your tracker already has this link." };
    console.error("update job failed", error);
    return { ok: false, message: failMessage };
  }
  if (!data) return { ok: false, message: NOT_FOUND };
  return { ok: true, job: data as TrackerJob };
}

/** Bell actions: the values are decided here, never sent by the client. */
async function reminderAction(
  id: unknown,
  values: (ctx: { supabase: Awaited<ReturnType<typeof createClient>>; userId: string }) => Promise<Record<string, unknown>>,
): Promise<JobResult> {
  const parsedId = JobId.safeParse(id);
  if (!parsedId.success) return { ok: false, message: NOT_FOUND };
  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };
  const update = await values({ supabase, userId: user.id });
  return writeJob(supabase, user.id, parsedId.data, update, "We couldn't update this reminder. Please try again.");
}

/** "Done" on a follow-up: clear the date. */
export async function completeFollowUp(id: unknown): Promise<JobResult> {
  return reminderAction(id, async () => ({ follow_up_on: null }));
}

/** "Snooze": today + 3 days in the user's time zone (not the old date + 3, which may still be overdue). */
export async function snoozeFollowUp(id: unknown): Promise<JobResult> {
  return reminderAction(id, async ({ supabase, userId }) => {
    const tz = safeTimeZone(await loadSavedTimeZone(supabase, userId));
    return { follow_up_on: addDays(todayIn(tz, Date.now()), SNOOZE_DAYS) };
  });
}

/** "Done" on an interview: hide it from the bell; the card keeps the time. */
export async function dismissInterview(id: unknown): Promise<JobResult> {
  return reminderAction(id, async () => ({ interview_dismissed_at: new Date().toISOString() }));
}

export async function updateJob(id: unknown, patch: unknown): Promise<JobResult> {
  return patchJob(id, patch, "We couldn't save your changes. Please try again.");
}

export async function setJobStatus(id: unknown, status: unknown): Promise<JobResult> {
  const parsed = JobStatus.safeParse(status);
  if (!parsed.success) return { ok: false, message: "Unknown status." };
  return patchJob(id, { status: parsed.data }, "We couldn't move this job. Please try again.");
}

export async function deleteJob(id: unknown): Promise<DeleteResult> {
  const parsedId = JobId.safeParse(id);
  if (!parsedId.success) return { ok: false, message: NOT_FOUND };

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const { data, error } = await supabase
    .from("jobs")
    .delete()
    .eq("id", parsedId.data)
    .eq("user_id", user.id)
    .select("id");
  if (error) {
    console.error("deleteJob failed", error);
    return { ok: false, message: "We couldn't delete this job. Please try again." };
  }
  if (!data?.length) return { ok: false, message: NOT_FOUND };
  return { ok: true };
}
