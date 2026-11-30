import { z } from "zod";

// ---------------------------------------------------------------------------
// 1. What Claude must return (sent as output_config.format). Kept plain:
//    structured outputs constrain the SHAPE; limits are checked in MatchApiChecked
//    and the truth rules in verify.ts.
// ---------------------------------------------------------------------------
export const MatchApi = z.strictObject({
  job: z.strictObject({
    title: z.string().nullable(), // as written in the post, else null
    company: z.string().nullable(),
  }),
  match_score: z.number().int(),
  matched_skills: z.array(z.string()),
  missing_skills: z.array(z.string()),
  tailored: z.array(
    z.strictObject({
      experience_id: z.string(), // alias "E1", "E2"…; mapped to the real id on the server
      original: z.string(),
      rewritten: z.string(),
    }),
  ),
});
export type MatchApi = z.infer<typeof MatchApi>;

export const MAX_TAILORED = 6;
export const MAX_SKILLS = 15;
export const MAX_REWRITTEN = 400;

const text = (max: number) => z.string().trim().min(1).max(max);

/** Server-side limits on the reply. Failing these = a failed analysis (not a silent trim). */
export const MatchApiChecked = z.strictObject({
  job: z.strictObject({ title: text(200).nullable(), company: text(200).nullable() }),
  match_score: z.number().int().min(0).max(100),
  matched_skills: z.array(text(80)).max(MAX_SKILLS),
  missing_skills: z.array(text(80)).max(MAX_SKILLS),
  // Length of `rewritten` is a per-bullet drop reason in verify.ts, not a whole-reply failure.
  tailored: z.array(z.strictObject({ experience_id: text(40), original: text(1000), rewritten: text(2000) })).max(MAX_TAILORED),
});

// ---------------------------------------------------------------------------
// 2. The profile the match runs against (loaded through RLS).
// ---------------------------------------------------------------------------
export type MatchExperience = {
  id: string; // DB uuid, never sent to Claude
  role: string;
  company: string;
  period: string | null; // display text, e.g. "Mar 2022 – Present"
  bullets: string[];
};
export type MatchProfile = { skills: string[]; experiences: MatchExperience[] };

// ---------------------------------------------------------------------------
// 3. After the truth checker.
// ---------------------------------------------------------------------------
export const DROP_REASONS = [
  "unknown_experience",
  "original_mismatch",
  "ungrounded_number",
  "ungrounded_term",
  "job_post_term",
  "unchanged",
  "duplicate",
  "too_long",
] as const;
export type DropReason = (typeof DROP_REASONS)[number];

export type DroppedBullet = { reason: DropReason; experience_ref: string | null; terms: string[] };

/** Drop notices sent back on save. Informational only (shown to the user), so a shape check is enough. */
export const DroppedList = z
  .array(
    z.strictObject({
      reason: z.enum(DROP_REASONS),
      experience_ref: z.string().max(10).nullable(),
      terms: z.array(z.string().max(80)).max(20),
    }),
  )
  .max(MAX_TAILORED);

export type TailoredSuggestion = {
  experience_id: string; // DB uuid
  bullet_index: number; // 1-based
  role: string;
  company: string;
  original: string; // the STORED bullet text
  rewritten: string;
};

export type MatchResult = {
  job: { title: string | null; company: string | null };
  match_score: number;
  matched_skills: string[];
  missing_skills: string[];
  tailored: TailoredSuggestion[];
  dropped: DroppedBullet[];
  skills_dropped: number;
};

export type MatchCheckStats = {
  bullets_returned: number;
  bullets_kept: number;
  skills_dropped: number;
  reason_counts: Partial<Record<DropReason, number>>;
};

// ---------------------------------------------------------------------------
// 4. Inputs to the server actions (client data is never trusted).
// ---------------------------------------------------------------------------
export const PostText = z
  .string()
  .trim()
  .min(80, "Paste the full job post (at least a few lines).")
  .max(20_000, "The job post can be at most 20,000 characters.");

export const AnalyseInput = z.strictObject({
  jobId: z.uuid().nullish(),
  postText: PostText,
});

export const SaveMatchInput = z.strictObject({
  jobId: z.uuid().nullish(),
  postText: PostText,
  title: z.string().trim().min(1, "Add a job title").max(200, "Job title can be at most 200 characters"),
  company: z
    .string()
    .trim()
    .max(200, "Company can be at most 200 characters")
    .nullish()
    .transform((s) => (s ? s : null)),
  result: z.strictObject({
    match_score: z.number().int().min(0).max(100),
    matched_skills: z.array(z.string().max(80)).max(MAX_SKILLS),
    missing_skills: z.array(z.string().max(80)).max(MAX_SKILLS),
    tailored: z
      .array(z.strictObject({ experience_id: z.uuid(), original: z.string().max(1000), rewritten: z.string().max(2000) }))
      .max(MAX_TAILORED),
    dropped: DroppedList.default([]),
  }),
});
export type SaveMatchInput = z.input<typeof SaveMatchInput>;

export const EditBulletInput = z.strictObject({
  id: z.uuid(),
  text: z.string().trim().min(1, "The bullet can't be empty.").max(600, "Keep the bullet under 600 characters."),
});

/** What the page shows for one bullet. `id` is null until the job is saved. */
export type ViewBullet = TailoredSuggestion & {
  id: string | null;
  edited: boolean;
  warnings: string[];
  accepted_text: string | null;
  /** The profile bullet changed after this analysis. */
  stale: boolean;
};

/** Stored in jobs.analysis (the 0001 check needs matched_skills / missing_skills arrays). */
export type SavedAnalysis = {
  matched_skills: string[];
  missing_skills: string[];
  dropped: DroppedBullet[];
  analysed_at: string;
  model: string;
};

/** Everything the match page renders for one analysis. */
export type MatchView = {
  jobId: string | null; // null = analysed but not saved to the tracker yet
  title: string | null;
  company: string | null;
  postText: string;
  score: number;
  matched_skills: string[];
  missing_skills: string[];
  dropped: DroppedBullet[];
  bullets: ViewBullet[];
};

/** A saved job the picker can analyse. */
export type PickableJob = { id: string; title: string; company: string | null; post_text: string | null; match_score: number | null };