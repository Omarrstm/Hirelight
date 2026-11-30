import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { loadMatchProfile } from "@/app/dashboard/match/load";
import {
  LETTER_COLUMNS,
  LETTER_DROP_REASONS,
  LETTER_LANGS,
  LETTER_TONES,
  type DroppedSentence,
  type Highlight,
  type LetterProfile,
  type LetterView,
} from "@/lib/letter/schema";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Every query runs through the user's session, so RLS scopes it to their own rows.

const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);

/** Profile fields + experiences + skills, or null without a profile. */
export async function loadLetterProfile(supabase: Supabase): Promise<LetterProfile | null> {
  const [{ data: me, error }, match] = await Promise.all([
    supabase.from("profiles").select("full_name, headline, email, location, languages").maybeSingle(),
    loadMatchProfile(supabase),
  ]);
  if (error || !me || !match) return null;
  return {
    full_name: (me.full_name as string | null) ?? null,
    headline: (me.headline as string | null) ?? null,
    email: (me.email as string | null) ?? null,
    location: (me.location as string | null) ?? null,
    languages: strings(me.languages),
    skills: match.skills,
    experiences: match.experiences,
  };
}

export type LetterJob = { id: string; title: string; company: string | null; postText: string; missingSkills: string[] };

export async function loadLetterJob(supabase: Supabase, jobId: string): Promise<LetterJob | null> {
  const { data } = await supabase.from("jobs").select("id, title, company, post_text, analysis").eq("id", jobId).maybeSingle();
  if (!data) return null;
  const analysis = (data.analysis ?? {}) as Record<string, unknown>;
  return {
    id: data.id as string,
    title: data.title as string,
    company: (data.company as string | null) ?? null,
    postText: ((data.post_text as string | null) ?? "").trim(),
    missingSkills: strings(analysis.missing_skills),
  };
}

/** The job's approved bullets (exactly the approved text) with any edit warnings they carry. */
export async function loadHighlights(supabase: Supabase, jobId: string): Promise<Highlight[]> {
  const { data, error } = await supabase
    .from("tailored_bullets")
    .select("experience_id, accepted_text, warnings")
    .eq("job_id", jobId)
    .not("accepted_text", "is", null)
    .order("position");
  if (error || !Array.isArray(data)) return [];
  return (data as { experience_id: string; accepted_text: string; warnings: unknown }[]).map((r) => ({
    experience_id: r.experience_id,
    text: r.accepted_text,
    warnings: strings(r.warnings),
  }));
}

const reasons = new Set<string>(LETTER_DROP_REASONS);
function droppedList(x: unknown): DroppedSentence[] {
  if (!Array.isArray(x)) return [];
  return x
    .filter((d): d is DroppedSentence => !!d && typeof d === "object" && reasons.has((d as DroppedSentence).reason))
    .map((d) => ({ reason: d.reason, sentence: typeof d.sentence === "string" ? d.sentence : "", terms: strings(d.terms) }));
}

export type LetterRow = {
  id: string;
  job_id: string;
  language: string;
  tone: string;
  body: string;
  edited: boolean;
  warnings: unknown;
  dropped: unknown;
  updated_at: string;
};

export function toLetterView(r: LetterRow): LetterView | null {
  const language = LETTER_LANGS.find((l) => l === r.language);
  const tone = LETTER_TONES.find((t) => t === r.tone);
  if (!language || !tone) return null;
  return {
    id: r.id,
    language,
    tone,
    body: r.body,
    edited: r.edited,
    warnings: strings(r.warnings),
    dropped: droppedList(r.dropped),
    updated_at: r.updated_at,
  };
}

/** Every letter written for this job (at most 9: one per language and tone). */
export async function loadLetters(supabase: Supabase, jobId: string): Promise<LetterView[]> {
  const { data, error } = await supabase.from("cover_letters").select(LETTER_COLUMNS).eq("job_id", jobId);
  if (error || !Array.isArray(data)) return [];
  return (data as LetterRow[]).map(toLetterView).filter((v): v is LetterView => v !== null);
}
