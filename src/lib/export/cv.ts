import { normalizeNeedle } from "@/lib/cv/grounding";
import type { LetterProfile } from "@/lib/letter/schema";

// The tailored CV is assembled from stored data only: the profile, plus the bullets the user
// approved for this job. Nothing here generates text.

export type CvApproval = { experience_id: string; bullet_index: number; original: string; accepted_text: string };

export type CvBullet = { text: string; tailored: boolean };
export type CvExperience = { role: string; company: string; period: string | null; bullets: CvBullet[] };

export type CvDoc = {
  name: string | null;
  headline: string | null;
  contact: string[]; // email, location
  experiences: CvExperience[];
  skills: string[];
  languages: string[];
  /** Approved bullets used, and approvals skipped because the profile bullet changed since. */
  stats: { tailored: number; stale: number };
};

const key = (s: string) => s.trim().toLowerCase();

/**
 * Matched skills first (in the analysis' order, spelled as in the profile), then the rest in
 * profile order. Only profile skills appear: a matched skill that isn't in the profile is ignored.
 */
export function orderSkills(profileSkills: string[], matched: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const s of profileSkills) if (s.trim() && !byKey.has(key(s))) byKey.set(key(s), s.trim());
  const first: string[] = [];
  for (const m of matched) {
    const hit = byKey.get(key(m));
    if (hit !== undefined && !first.includes(hit)) first.push(hit);
  }
  return [...first, ...[...byKey.values()].filter((s) => !first.includes(s))];
}

export function buildTailoredCv(profile: LetterProfile, approvals: CvApproval[], matchedSkills: string[]): CvDoc {
  // first approval per (experience, bullet) wins; rows come ordered by position
  const approved = new Map<string, CvApproval>();
  for (const a of approvals) {
    const k = `${a.experience_id}#${a.bullet_index}`;
    if (!approved.has(k)) approved.set(k, a);
  }

  let tailored = 0;
  const experiences = profile.experiences.map((e) => ({
    role: e.role.trim(),
    company: e.company.trim(),
    period: e.period,
    bullets: e.bullets.flatMap((current, i): CvBullet[] => {
      const a = approved.get(`${e.id}#${i + 1}`);
      if (a && normalizeNeedle(a.original) === normalizeNeedle(current) && a.accepted_text.trim()) {
        tailored++;
        return [{ text: a.accepted_text.trim(), tailored: true }];
      }
      // no approval, or approved for a bullet the user has since changed: the current bullet
      return current.trim() ? [{ text: current.trim(), tailored: false }] : [];
    }),
  }));

  const clean = (s: string | null) => s?.trim() || null;
  return {
    name: clean(profile.full_name),
    headline: clean(profile.headline),
    contact: [clean(profile.email), clean(profile.location)].filter((s): s is string => s !== null),
    experiences,
    skills: orderSkills(profile.skills, matchedSkills),
    languages: profile.languages.map((l) => l.trim()).filter(Boolean),
    // every approval not used above is out of date (changed or removed profile bullet)
    stats: { tailored, stale: approved.size - tailored },
  };
}
