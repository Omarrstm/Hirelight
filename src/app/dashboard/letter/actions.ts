"use server";

import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { writeLetterWithClaude } from "@/lib/ai/write-letter";
import { LETTER_MODEL, LetterParseError, buildLetterPrompt } from "@/lib/ai/letter-prompt";
import { isAiMockEnabled } from "@/lib/ai/mock-guard";
import { AiLimitError } from "@/lib/ai/usage";
import { checkLetterEdit, composeBody, verifyLetter } from "@/lib/letter/verify";
import { EditLetterInput, GenerateInput, LETTER_COLUMNS, type LetterApi, type LetterContext, type LetterView } from "@/lib/letter/schema";
import { firstIssue } from "@/lib/jobs/schema";
import { loadHighlights, loadLetterJob, loadLetterProfile, toLetterView, type LetterRow } from "./load";

export type LetterActionResult =
  | { ok: true; letter: LetterView }
  | { ok: false; message: string; needsConfirm?: boolean };

const EXPIRED = "Your session has expired. Please log in again.";
const NOT_FOUND = "This job no longer exists. Refresh the page.";
const NO_POST = "This job has no job post yet. Paste it on the Job match page first, so the letter can speak to it.";
const NO_PROFILE = "We couldn't load your profile. Refresh the page.";
const NO_EXPERIENCE = "Add your work experience to your profile first, so there's something to write about.";
const TOO_MUCH_DROPPED =
  "We couldn't write a letter we could check against your profile: too much of it wasn't backed by your experience. Please try again.";
const SAVE_FAILED = "We couldn't save this letter. Please try again.";
const EDITED = "You've edited this letter. Regenerating replaces your edits.";

async function session() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}
type Supabase = Awaited<ReturnType<typeof createClient>>;

function aiErrorMessage(err: unknown): string {
  if (err instanceof AiLimitError) return "You've used this month's AI budget. It resets at the start of next month.";
  if (err instanceof LetterParseError && err.reason === "refusal")
    return "Claude declined to write this letter. Try trimming the job post to just the job description.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is busy right now. Please try again in a minute.";
  return "We couldn't write the letter. Please try again.";
}

/** Everything the letter may be built from, loaded through RLS. */
async function context(supabase: Supabase, jobId: string, lang: LetterContext["lang"], tone: LetterContext["tone"]) {
  const [job, profile, highlights] = await Promise.all([
    loadLetterJob(supabase, jobId),
    loadLetterProfile(supabase),
    loadHighlights(supabase, jobId),
  ]);
  if (!job) return { error: NOT_FOUND } as const;
  if (!profile) return { error: NO_PROFILE } as const;
  const ctx: LetterContext = {
    lang,
    tone,
    profile,
    highlights,
    job: { title: job.title, company: job.company },
    postText: job.postText,
    missingSkills: job.missingSkills,
  };
  return { ctx } as const;
}

/**
 * Write (or rewrite) the letter for one job, language and tone. There is one letter per
 * combination: a new one REPLACES the old. If the stored one was edited by the user, nothing
 * happens (and nothing is spent) until the user confirms.
 */
export async function generateLetter(input: unknown): Promise<LetterActionResult> {
  const parsed = GenerateInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { jobId, language, tone, confirmReplace } = parsed.data;

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const loaded = await context(supabase, jobId, language, tone);
  if ("error" in loaded) return { ok: false, message: loaded.error! };
  const { ctx } = loaded;
  if (ctx.postText.length < 80) return { ok: false, message: NO_POST };
  if (!ctx.profile.experiences.some((e) => e.bullets.some((b) => b.trim() !== ""))) return { ok: false, message: NO_EXPERIENCE };

  const { data: existing } = await supabase
    .from("cover_letters")
    .select("id, edited")
    .eq("job_id", jobId)
    .eq("language", language)
    .eq("tone", tone)
    .maybeSingle();
  if (existing?.edited && !confirmReplace) return { ok: false, message: EDITED, needsConfirm: true };

  let api: LetterApi;
  try {
    api = await writeLetterWithClaude(user.id, buildLetterPrompt(ctx), language);
  } catch (err) {
    if (!(err instanceof AiLimitError)) console.error("cover letter failed", err instanceof Error ? err.message : err);
    return { ok: false, message: aiErrorMessage(err) };
  }

  const check = verifyLetter(api, ctx);
  // Counts and reason codes only: never letter, CV or post text.
  console.info("cover letter check", {
    language,
    sentences: check.stats.sentences,
    kept: check.stats.kept,
    reasons: check.dropped.map((d) => d.reason),
  });
  if (check.failed) return { ok: false, message: TOO_MUCH_DROPPED };

  const { data, error } = await supabase
    .from("cover_letters")
    .upsert(
      {
        job_id: jobId,
        language,
        tone,
        body: composeBody(check.letter, ctx.profile.full_name),
        edited: false,
        warnings: [],
        dropped: check.dropped,
        model: isAiMockEnabled() ? "mock" : LETTER_MODEL,
      },
      { onConflict: "job_id,language,tone" },
    )
    .select(LETTER_COLUMNS)
    .single();
  const view = data ? toLetterView(data as LetterRow) : null;
  if (error || !view) {
    console.error("save cover letter failed", error?.code);
    return { ok: false, message: SAVE_FAILED };
  }
  return { ok: true, letter: view };
}

/**
 * The user's own wording. Never blocked; terms that aren't backed by their profile are stored
 * as a warning that stays visible until the text changes again.
 */
export async function editLetter(input: unknown): Promise<LetterActionResult> {
  const parsed = EditLetterInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { id, body } = parsed.data;

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const { data: row } = await supabase.from("cover_letters").select(LETTER_COLUMNS).eq("id", id).maybeSingle();
  const current = row ? toLetterView(row as LetterRow) : null;
  if (!row || !current) return { ok: false, message: "This letter no longer exists. Refresh the page." };
  if (current.body === body) return { ok: true, letter: current };

  const loaded = await context(supabase, (row as LetterRow).job_id, current.language, current.tone);
  if ("error" in loaded) return { ok: false, message: loaded.error! };
  const warnings = checkLetterEdit(body, loaded.ctx);

  const { data, error } = await supabase
    .from("cover_letters")
    .update({ body, edited: true, warnings })
    .eq("id", id)
    .select(LETTER_COLUMNS)
    .maybeSingle();
  const view = data ? toLetterView(data as LetterRow) : null;
  if (error || !view) {
    console.error("edit cover letter failed", error?.code);
    return { ok: false, message: "We couldn't save your edit. Please try again." };
  }
  return { ok: true, letter: view };
}
