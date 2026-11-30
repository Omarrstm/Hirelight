"use server";

import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { analyseMatchWithClaude } from "@/lib/ai/match-job";
import { MATCH_MODEL, MatchParseError, buildMatchPrompt } from "@/lib/ai/match-prompt";
import { isAiMockEnabled } from "@/lib/ai/mock-guard";
import { AiLimitError } from "@/lib/ai/usage";
import { logMatchCheck } from "@/lib/match/log";
import { checkEdit, verifyMatch } from "@/lib/match/verify";
import {
  AnalyseInput,
  EditBulletInput,
  SaveMatchInput,
  type MatchApi,
  type MatchProfile,
  type MatchResult,
  type MatchView,
  type SavedAnalysis,
} from "@/lib/match/schema";
import { firstIssue, JobId } from "@/lib/jobs/schema";
import { loadJobMatch, loadMatchProfile } from "./load";

export type MatchActionResult = { ok: true; view: MatchView } | { ok: false; message: string };
export type BulletPatch = { id: string; rewritten: string; edited: boolean; warnings: string[]; accepted_text: string | null };
export type BulletResult = { ok: true; bullet: BulletPatch } | { ok: false; message: string };

const EXPIRED = "Your session has expired. Please log in again.";
const NOT_FOUND = "This job no longer exists. Refresh the page.";
const NO_EXPERIENCE = "Add your work experience to your profile first, so there's something to match.";
const SAVE_FAILED = "We couldn't save this analysis. Please try again.";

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
  if (err instanceof MatchParseError && err.reason === "refusal")
    return "Claude declined to analyse this post. Try pasting only the job description.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is busy right now. Please try again in a minute.";
  return "We couldn't analyse this job post. Please try again.";
}

const hasBullets = (p: MatchProfile) => p.experiences.some((e) => e.bullets.some((b) => b.trim() !== ""));

/** Saves a verified result (create the job when jobId is null). Returns the job id. */
async function persist(
  supabase: Supabase,
  args: { jobId: string | null; title: string; company: string | null; postText: string; result: MatchResult },
): Promise<string | null> {
  const analysis: SavedAnalysis = {
    matched_skills: args.result.matched_skills,
    missing_skills: args.result.missing_skills,
    dropped: args.result.dropped,
    analysed_at: new Date().toISOString(),
    model: isAiMockEnabled() ? "mock" : MATCH_MODEL,
  };
  const { data, error } = await supabase.rpc("save_match", {
    p_job_id: args.jobId,
    p_job: { title: args.title, company: args.company },
    p_post_text: args.postText,
    p_score: args.result.match_score,
    p_analysis: analysis,
    p_bullets: args.result.tailored.map((t) => ({
      experience_id: t.experience_id,
      bullet_index: t.bullet_index,
      original: t.original,
      rewritten: t.rewritten,
    })),
  });
  if (error) {
    console.error("save_match failed", error.code, error.message);
    return null;
  }
  return data as string;
}

function unsavedView(result: MatchResult, postText: string): MatchView {
  return {
    jobId: null,
    title: result.job.title,
    company: result.job.company,
    postText,
    score: result.match_score,
    matched_skills: result.matched_skills,
    missing_skills: result.missing_skills,
    dropped: result.dropped,
    bullets: result.tailored.map((t) => ({ ...t, id: null, edited: false, warnings: [], accepted_text: null, stale: false })),
  };
}

/**
 * Analyse a job post against the signed-in user's profile. With `jobId` (a saved job) the
 * result is saved straight away and REPLACES the job's previous analysis; without it the
 * result is returned unsaved (Save to tracker stores it).
 */
export async function analyseMatch(input: unknown): Promise<MatchActionResult> {
  const parsed = AnalyseInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { postText } = parsed.data;
  const jobId = parsed.data.jobId ?? null;

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const profile = await loadMatchProfile(supabase);
  if (!profile) return { ok: false, message: "We couldn't load your profile. Refresh the page." };
  if (!hasBullets(profile)) return { ok: false, message: NO_EXPERIENCE };

  let job: { title: string; company: string | null } | null = null;
  if (jobId) {
    const { data } = await supabase.from("jobs").select("title, company").eq("id", jobId).eq("user_id", user.id).maybeSingle();
    if (!data) return { ok: false, message: NOT_FOUND };
    job = data as { title: string; company: string | null };
  }

  const { userMessage, aliases } = buildMatchPrompt(profile, postText);
  let api: MatchApi;
  try {
    api = await analyseMatchWithClaude(user.id, userMessage);
  } catch (err) {
    if (!(err instanceof AiLimitError)) console.error("job match failed", err instanceof Error ? err.message : err);
    return { ok: false, message: aiErrorMessage(err) };
  }

  const { result, stats } = verifyMatch({ api, profile, aliases, postText });
  await logMatchCheck(supabase, { jobId, model: isAiMockEnabled() ? "mock" : MATCH_MODEL, stats });

  if (!job || !jobId) return { ok: true, view: unsavedView(result, postText) };

  const saved = await persist(supabase, { jobId, title: job.title, company: job.company, postText, result });
  if (!saved) return { ok: false, message: SAVE_FAILED };
  const view = await loadJobMatch(supabase, saved, profile);
  return view ? { ok: true, view } : { ok: false, message: SAVE_FAILED };
}

/**
 * Save an unsaved analysis to the tracker. The result comes from the browser, so it is
 * NOT trusted: every bullet and skill is checked again against the stored profile.
 */
export async function saveMatch(input: unknown): Promise<MatchActionResult> {
  const parsed = SaveMatchInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { postText, title, company, result: sent } = parsed.data;

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const profile = await loadMatchProfile(supabase);
  if (!profile) return { ok: false, message: "We couldn't load your profile. Refresh the page." };

  const { aliases } = buildMatchPrompt(profile, postText);
  const aliasOf = new Map([...aliases].map(([alias, id]) => [id, alias]));
  const api: MatchApi = {
    job: { title, company },
    match_score: sent.match_score,
    matched_skills: sent.matched_skills,
    missing_skills: sent.missing_skills,
    tailored: sent.tailored.map((t) => ({
      experience_id: aliasOf.get(t.experience_id) ?? "unknown",
      original: t.original,
      rewritten: t.rewritten,
    })),
  };
  const { result } = verifyMatch({ api, profile, aliases, postText });
  result.dropped = [...sent.dropped, ...result.dropped].slice(0, 12);

  const jobId = await persist(supabase, { jobId: parsed.data.jobId ?? null, title, company, postText, result });
  if (!jobId) return { ok: false, message: SAVE_FAILED };
  const view = await loadJobMatch(supabase, jobId, profile);
  return view ? { ok: true, view } : { ok: false, message: SAVE_FAILED };
}

type BulletRow = {
  id: string;
  job_id: string;
  experience_id: string;
  rewritten: string;
  edited: boolean;
  warnings: unknown;
  accepted_text: string | null;
};
const BULLET_COLUMNS = "id, job_id, experience_id, rewritten, edited, warnings, accepted_text";
const toPatch = (r: BulletRow): BulletPatch => ({
  id: r.id,
  rewritten: r.rewritten,
  edited: r.edited,
  warnings: Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === "string") : [],
  accepted_text: r.accepted_text,
});

/**
 * The user's own wording for a tailored bullet. Never blocked; terms that aren't in their
 * profile are stored as a warning that stays visible. The DB withdraws any earlier approval.
 */
export async function editTailoredBullet(input: unknown): Promise<BulletResult> {
  const parsed = EditBulletInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { id, text } = parsed.data;

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const { data: row } = await supabase.from("tailored_bullets").select(BULLET_COLUMNS).eq("id", id).maybeSingle();
  if (!row) return { ok: false, message: "This bullet no longer exists. Refresh the page." };
  const bullet = row as BulletRow;
  if (bullet.rewritten === text) return { ok: true, bullet: toPatch(bullet) };

  const [{ data: job }, profile] = await Promise.all([
    supabase.from("jobs").select("post_text, analysis").eq("id", bullet.job_id).maybeSingle(),
    loadMatchProfile(supabase),
  ]);
  const exp = profile?.experiences.find((e) => e.id === bullet.experience_id);
  if (!job || !profile || !exp) return { ok: false, message: "We couldn't load this bullet. Refresh the page." };
  const missing = ((job.analysis as { missing_skills?: unknown })?.missing_skills ?? []) as string[];
  const warnings = checkEdit(text, exp, profile.skills, (job.post_text as string | null) ?? "", Array.isArray(missing) ? missing : []);

  // The tailored_bullets_guard trigger sets edited = true and clears accepted_text.
  const { data, error } = await supabase
    .from("tailored_bullets")
    .update({ rewritten: text, warnings })
    .eq("id", id)
    .select(BULLET_COLUMNS)
    .maybeSingle();
  if (error || !data) {
    console.error("edit tailored bullet failed", error?.code);
    return { ok: false, message: "We couldn't save your edit. Please try again." };
  }
  return { ok: true, bullet: toPatch(data as BulletRow) };
}

/** "Use this": approve exactly the text stored now (never text sent by the browser). */
export async function setBulletApproval(id: unknown, approve: unknown): Promise<BulletResult> {
  const parsedId = JobId.safeParse(id);
  if (!parsedId.success || typeof approve !== "boolean") return { ok: false, message: "This bullet no longer exists." };

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const { data: row } = await supabase.from("tailored_bullets").select(BULLET_COLUMNS).eq("id", parsedId.data).maybeSingle();
  if (!row) return { ok: false, message: "This bullet no longer exists. Refresh the page." };
  const current = row as BulletRow;

  const { data, error } = await supabase
    .from("tailored_bullets")
    .update({ accepted_text: approve ? current.rewritten : null })
    .eq("id", current.id)
    .eq("rewritten", current.rewritten) // changed meanwhile -> nothing updated
    .select(BULLET_COLUMNS)
    .maybeSingle();
  if (error) {
    console.error("approve tailored bullet failed", error.code);
    return { ok: false, message: "We couldn't save that. Please try again." };
  }
  if (!data) return { ok: false, message: "This bullet changed in another tab. Refresh the page." };
  return { ok: true, bullet: toPatch(data as BulletRow) };
}
