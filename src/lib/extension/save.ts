import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { ExtensionJob } from "./schema";

export type SaveOutcome =
  | { status: "invalid_token" }
  | { status: "rate_limited" }
  | { status: "duplicate"; jobId: string }
  | { status: "created"; jobId: string };

/** Revoke the one token with this hash (extension_revoke_token, 0009). True if it was active. Throws on a database error. */
export async function revokeTokenByHash(tokenHash: string): Promise<boolean> {
  const { data, error } = await adminClient().rpc("extension_revoke_token", { p_token_hash: tokenHash });
  if (error) throw error;
  return data === true;
}

/**
 * Save a job for the owner of `tokenHash` (extension_save_job, 0008_extension.sql).
 * The function finds the owner from the hash; no user id is passed from here.
 * Throws on a database error.
 */
export async function saveExtensionJob(tokenHash: string, job: ExtensionJob): Promise<SaveOutcome> {
  const { data, error } = await adminClient().rpc("extension_save_job", {
    p_token_hash: tokenHash,
    p_title: job.title,
    p_company: job.company,
    p_location: job.location,
    p_url: job.url,
    p_post_text: job.post_text,
  });
  if (error) throw error;
  const r = data as { status?: string; job_id?: string } | null;
  switch (r?.status) {
    case "invalid_token":
    case "rate_limited":
      return { status: r.status };
    case "duplicate":
    case "created":
      if (typeof r.job_id === "string") return { status: r.status, jobId: r.job_id };
  }
  throw new Error(`unexpected extension_save_job result: ${JSON.stringify(data)}`);
}
