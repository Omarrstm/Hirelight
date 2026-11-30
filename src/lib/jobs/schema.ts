import { z } from "zod";

export const JOB_STATUSES = ["saved", "applied", "interview", "offer", "rejected"] as const;
export const JobStatus = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof JobStatus>;

export const STATUS_LABEL: Record<JobStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
};

export const JobId = z.uuid();

/** Trimmed text; empty becomes null. Same limits as the DB checks in 0003_jobs_tracker.sql. */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .max(max, `${label} can be at most ${max.toLocaleString("en")} characters`)
    .nullish()
    .transform((s) => {
      const t = s?.trim();
      return t ? t : null;
    });

const title = z
  .string()
  .trim()
  .min(1, "Add a job title")
  .max(200, "Job title can be at most 200 characters");

export const JobInput = z.object({
  title,
  company: optionalText(200, "Company"),
  post_text: optionalText(20_000, "Job post"),
});
export type JobInput = z.input<typeof JobInput>;

export const JobPatch = z
  .object({
    title: title.optional(),
    company: optionalText(200, "Company").optional(),
    post_text: optionalText(20_000, "Job post").optional(),
    status: JobStatus.optional(),
  })
  .strict()
  .refine((p) => Object.values(p).some((v) => v !== undefined), "Nothing to update");
export type JobPatch = z.input<typeof JobPatch>;

/** What the tracker reads and shows. */
export type TrackerJob = {
  id: string;
  title: string;
  company: string | null;
  post_text: string | null;
  match_score: number | null;
  status: JobStatus;
  status_changed_at: string;
  created_at: string;
};

export const TRACKER_COLUMNS = "id, title, company, post_text, match_score, status, status_changed_at, created_at";

/** First issue as one readable sentence. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form.";
}
