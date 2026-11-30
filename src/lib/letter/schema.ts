import { z } from "zod";
import type { MatchExperience } from "@/lib/match/schema";

// ---------------------------------------------------------------------------
// 1. What Claude must return (sent as output_config.format): shape only.
// ---------------------------------------------------------------------------
export const LetterApi = z.strictObject({
  greeting: z.string(), // salutation line only, e.g. "Dear Rota Freight hiring team,"
  paragraphs: z.array(z.string()), // body paragraphs, in order
  sign_off: z.string(), // closing phrase only, NO name ("Best regards,")
});
export type LetterApi = z.infer<typeof LetterApi>;

/** Server-side limits on the reply. Failing these = a failed run (not a silent trim). */
export const LetterApiChecked = z.strictObject({
  greeting: z.string().trim().min(1).max(150),
  paragraphs: z.array(z.string().trim().min(1).max(1200)).min(2).max(5),
  sign_off: z.string().trim().min(1).max(80),
});

// ---------------------------------------------------------------------------
// 2. Options.
// ---------------------------------------------------------------------------
export const LETTER_LANGS = ["en", "tr", "ar"] as const;
export const LETTER_TONES = ["formal", "warm", "direct"] as const;
export type LetterLang = (typeof LETTER_LANGS)[number];
export type LetterTone = (typeof LETTER_TONES)[number];

export const LANG_LABEL: Record<LetterLang, string> = { en: "English", tr: "Türkçe", ar: "العربية" };
export const TONE_LABEL: Record<LetterTone, { label: string; hint: string }> = {
  formal: { label: "Formal", hint: "Polished and classic" },
  warm: { label: "Warm", hint: "Friendly, still professional" },
  direct: { label: "Direct", hint: "Short and confident" },
};

// ---------------------------------------------------------------------------
// 3. What the letter is built from (all loaded through RLS).
// ---------------------------------------------------------------------------
export type LetterProfile = {
  full_name: string | null;
  headline: string | null;
  email: string | null;
  location: string | null;
  languages: string[];
  skills: string[];
  experiences: MatchExperience[];
};

/** An approved tailored bullet (accepted_text) and the edit warnings it still carries. */
export type Highlight = { experience_id: string; text: string; warnings: string[] };

export type LetterContext = {
  lang: LetterLang;
  tone: LetterTone;
  profile: LetterProfile;
  highlights: Highlight[];
  /** As the user saved the job (jobs.title / jobs.company), not as the post says. */
  job: { title: string; company: string | null };
  postText: string;
  missingSkills: string[];
};

// ---------------------------------------------------------------------------
// 4. After the truth checker.
// ---------------------------------------------------------------------------
export const LETTER_DROP_REASONS = [
  "ungrounded_number",
  "ungrounded_term",
  "job_post_term",
  "missing_skill",
  "placeholder",
  "greeting_replaced",
  "sign_off_replaced",
] as const;
export type LetterDropReason = (typeof LETTER_DROP_REASONS)[number];

export type DroppedSentence = { reason: LetterDropReason; sentence: string; terms: string[] };

export type VerifiedLetter = { greeting: string; paragraphs: string[]; sign_off: string };

// ---------------------------------------------------------------------------
// 5. Inputs to the server actions (client data is never trusted).
// ---------------------------------------------------------------------------
export const MAX_BODY = 8000;

export const GenerateInput = z.strictObject({
  jobId: z.uuid(),
  language: z.enum(LETTER_LANGS),
  tone: z.enum(LETTER_TONES),
  confirmReplace: z.boolean().default(false),
});
export type GenerateInput = z.input<typeof GenerateInput>;

export const EditLetterInput = z.strictObject({
  id: z.uuid(),
  body: z.string().trim().min(1, "The letter can't be empty.").max(MAX_BODY, "Keep the letter under 8,000 characters."),
});

/** One stored letter, as the page shows it. */
export type LetterView = {
  id: string;
  language: LetterLang;
  tone: LetterTone;
  body: string;
  edited: boolean;
  warnings: string[];
  dropped: DroppedSentence[];
  updated_at: string;
};

export const LETTER_COLUMNS = "id, job_id, language, tone, body, edited, warnings, dropped, updated_at";
