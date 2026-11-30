"use server";

import { createClient } from "@/lib/supabase/server";
import { JobId, JobInput, JobPatch, JobStatus, TRACKER_COLUMNS, firstIssue, type TrackerJob } from "@/lib/jobs/schema";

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

  const { data, error } = await supabase
    .from("jobs")
    .update(parsed.data)
    .eq("id", parsedId.data)
    .eq("user_id", user.id)
    .select(TRACKER_COLUMNS)
    .maybeSingle();
  if (error) {
    console.error("update job failed", error);
    return { ok: false, message: failMessage };
  }
  if (!data) return { ok: false, message: NOT_FOUND };
  return { ok: true, job: data as TrackerJob };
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
