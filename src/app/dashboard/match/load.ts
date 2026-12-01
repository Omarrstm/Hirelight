import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { toMatchProfile, type ExperienceRow } from "@/lib/match/profile";
import { normalizeNeedle } from "@/lib/cv/grounding";
import type { DroppedBullet, MatchProfile, MatchView, PickableJob, ViewBullet } from "@/lib/match/schema";

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Every query runs through the user's session, so RLS scopes it to their own rows.

/** The signed-in user's experiences (in order) and skills, or null without a profile. */
export async function loadMatchProfile(supabase: Supabase): Promise<MatchProfile | null> {
  const { data: profile, error } = await supabase.from("profiles").select("id").maybeSingle();
  if (error || !profile) return null;
  const [{ data: experiences, error: e1 }, { data: skills, error: e2 }] = await Promise.all([
    supabase
      .from("experiences")
      .select("id, role, company, start_date, start_precision, end_date, end_precision, bullets")
      .eq("profile_id", profile.id)
      .order("position")
      .order("created_at"),
    supabase.from("skills").select("name").eq("profile_id", profile.id).order("name"),
  ]);
  if (e1 || e2) return null;
  return toMatchProfile((experiences ?? []) as ExperienceRow[], (skills ?? []).map((s) => s.name as string));
}

export async function listPickableJobs(supabase: Supabase, userId: string): Promise<PickableJob[]> {
  const { data, error } = await supabase
    .from("jobs")
    .select("id, title, company, post_text, match_score")
    .eq("user_id", userId)
    .order("status_changed_at", { ascending: false });
  if (error) {
    console.error("listPickableJobs failed", error);
    return [];
  }
  return (data ?? []) as PickableJob[];
}

type BulletRow = {
  id: string;
  experience_id: string;
  bullet_index: number;
  original: string;
  rewritten: string;
  edited: boolean;
  warnings: unknown;
  accepted_text: string | null;
};

const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);

/** A saved job's last analysis, or null if it was never analysed. */
export async function loadJobMatch(supabase: Supabase, jobId: string, profile: MatchProfile): Promise<MatchView | null> {
  const [{ data: job }, { data: rows }] = await Promise.all([
    supabase.from("jobs").select("id, title, company, post_text, match_score, analysis").eq("id", jobId).maybeSingle(),
    supabase
      .from("tailored_bullets")
      .select("id, experience_id, bullet_index, original, rewritten, edited, warnings, accepted_text")
      .eq("job_id", jobId)
      .order("position"),
  ]);
  if (!job || job.match_score == null) return null;
  const analysis = (job.analysis ?? {}) as Record<string, unknown>;

  const byId = new Map(profile.experiences.map((e) => [e.id, e]));
  const bullets: ViewBullet[] = ((rows ?? []) as BulletRow[]).map((r) => {
    const exp = byId.get(r.experience_id);
    const current = exp?.bullets[r.bullet_index - 1];
    return {
      id: r.id,
      experience_id: r.experience_id,
      bullet_index: r.bullet_index,
      role: exp?.role ?? "",
      company: exp?.company ?? "",
      original: r.original,
      rewritten: r.rewritten,
      edited: r.edited,
      warnings: strings(r.warnings),
      accepted_text: r.accepted_text,
      stale: current === undefined || normalizeNeedle(current) !== normalizeNeedle(r.original),
    };
  });

  return {
    jobId: job.id as string,
    title: job.title as string,
    company: job.company as string | null,
    postText: (job.post_text as string | null) ?? "",
    score: job.match_score as number,
    matched_skills: strings(analysis.matched_skills),
    missing_skills: strings(analysis.missing_skills),
    dropped: (Array.isArray(analysis.dropped) ? analysis.dropped : []) as DroppedBullet[],
    bullets,
  };
}

export type ApprovedBullet = { experience_id: string; bullet_index: number; original: string; accepted_text: string };

/**
 * For the tailored-CV export: exactly the text the user approved, nothing else.
 * (accepted_text is cleared by the DB whenever the bullet's text changes.) `rewritten` is
 * deliberately NOT selected: unapproved suggestions never reach the export code.
 * `original` is only used to spot approvals whose profile bullet has changed since.
 */
export async function loadApprovedBullets(supabase: Supabase, jobId: string): Promise<ApprovedBullet[]> {
  const { data, error } = await supabase
    .from("tailored_bullets")
    .select("experience_id, bullet_index, original, accepted_text")
    .eq("job_id", jobId)
    .not("accepted_text", "is", null)
    .order("position");
  if (error) throw error;
  return (data ?? []) as ApprovedBullet[];
}
