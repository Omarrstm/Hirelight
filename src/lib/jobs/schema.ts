import { z } from "zod";
import { isDateString } from "@/lib/reminders/time";
import { MAX_URL_LENGTH, normalizeJobUrl } from "./normalize-url";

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

/** A job page link: stored normalized (same rule as the extension), empty becomes null. */
export const JobUrl = z
  .string()
  .max(MAX_URL_LENGTH, "That link is too long")
  .nullish()
  .transform((s, ctx) => {
    const t = s?.trim();
    if (!t) return null;
    const url = normalizeJobUrl(t);
    if (!url) {
      ctx.addIssue({ code: "custom", message: "Enter a full link starting with https://" });
      return z.NEVER;
    }
    return url;
  });

export const JobInput = z.object({
  title,
  company: optionalText(200, "Company"),
  post_text: optionalText(20_000, "Job post"),
});
export type JobInput = z.input<typeof JobInput>;

/** A follow-up day, "YYYY-MM-DD". Same range as the DB check in 0007_reminders.sql. */
export const FollowUpDate = z
  .string()
  .refine((s) => isDateString(s) && s >= "2000-01-01" && s <= "2100-12-31", "Pick a valid follow-up date");

/** An interview moment with an explicit offset; stored as UTC. Same range as the DB check. */
export const InterviewAt = z.iso
  .datetime({ offset: true, message: "Pick a valid interview date and time" })
  .refine((s) => {
    const t = Date.parse(s);
    return t >= Date.UTC(2000, 0, 1) && t < Date.UTC(2101, 0, 1);
  }, "Pick a valid interview date and time")
  .transform((s) => new Date(s).toISOString());

export const JobPatch = z
  .object({
    title: title.optional(),
    company: optionalText(200, "Company").optional(),
    location: optionalText(200, "Location").optional(),
    url: JobUrl.optional(),
    post_text: optionalText(20_000, "Job post").optional(),
    status: JobStatus.optional(),
    follow_up_on: FollowUpDate.nullable().optional(),
    interview_at: InterviewAt.nullable().optional(),
  })
  .strict()
  .refine((p) => Object.values(p).some((v) => v !== undefined), "Nothing to update");
export type JobPatch = z.input<typeof JobPatch>;

/** What the tracker reads and shows. */
export type TrackerJob = {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  url: string | null;
  post_text: string | null;
  match_score: number | null;
  status: JobStatus;
  status_changed_at: string;
  created_at: string;
  interview_at: string | null;
  follow_up_on: string | null;
  interview_dismissed_at: string | null;
};

export const TRACKER_COLUMNS =
  "id, title, company, location, url, post_text, match_score, status, status_changed_at, created_at, interview_at, follow_up_on, interview_dismissed_at";

/** Reminders (badges, the bell) only apply while a job is in one of these columns. */
export const REMINDER_STATUSES = ["applied", "interview"] as const satisfies readonly JobStatus[];
export const hasReminders = (status: JobStatus): boolean => (REMINDER_STATUSES as readonly JobStatus[]).includes(status);

/** First issue as one readable sentence. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the form.";
}
