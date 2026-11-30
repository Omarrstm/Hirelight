import { buildHaystack, isGrounded, normalizeNeedle } from "@/lib/cv/grounding";
import {
  MAX_REWRITTEN,
  type DropReason,
  type DroppedBullet,
  type MatchApi,
  type MatchCheckStats,
  type MatchExperience,
  type MatchProfile,
  type MatchResult,
  type TailoredSuggestion,
} from "./schema";

// The truth rule for job match, enforced in code. Pure and deterministic: it runs on every
// Claude reply AND again on save (results coming back from the browser are re-checked).
//
// A rewritten bullet may only use facts from the SAME experience (role, company, dates,
// bullets) plus the profile's skill list. Every number, and every word that looks like a
// name, tool, company or technology, must already be there. One bad term drops the whole
// bullet: editing a sentence to remove a word could change what it claims.

import {
  COMMON,
  buildEvidence,
  buildPostTerms,
  findUngrounded,
  flagged,
  inEvidence,
  tokens,
  type Evidence,
} from "@/lib/truth/terms";

export { buildEvidence, buildPostTerms, findUngrounded, type Evidence, type PostTerms, type TermCheck } from "@/lib/truth/terms";

export function experienceEvidence(exp: MatchExperience, skills: string[]): Evidence {
  return buildEvidence([exp.role, exp.company, exp.period, ...exp.bullets, ...skills]);
}

// ---------- the whole reply ----------

export type VerifyInput = {
  api: MatchApi;
  profile: MatchProfile;
  /** "E1" -> experience uuid, built with the prompt. */
  aliases: Map<string, string>;
  postText: string;
};

export function verifyMatch({ api, profile, aliases, postText }: VerifyInput): { result: MatchResult; stats: MatchCheckStats } {
  const byId = new Map(profile.experiences.map((e) => [e.id, e]));
  const postTerms = buildPostTerms(postText, api.missing_skills);
  const dropped: DroppedBullet[] = [];
  const tailored: TailoredSuggestion[] = [];
  const seen = new Set<string>();

  const drop = (reason: DropReason, experience_ref: string | null, terms: string[] = []) =>
    dropped.push({ reason, experience_ref, terms });

  for (const t of api.tailored) {
    const ref = t.experience_id.trim();
    const expId = aliases.get(ref);
    const exp = expId ? byId.get(expId) : undefined;
    if (!exp) {
      drop("unknown_experience", null);
      continue;
    }
    const want = normalizeNeedle(t.original);
    const idx = exp.bullets.findIndex((b) => normalizeNeedle(b) === want);
    if (!want || idx === -1) {
      drop("original_mismatch", ref);
      continue;
    }
    const rewritten = normalizeNeedle(t.rewritten);
    if (!rewritten) {
      drop("unchanged", ref);
      continue;
    }
    if (rewritten.length > MAX_REWRITTEN) {
      drop("too_long", ref);
      continue;
    }
    if (rewritten.toLocaleLowerCase("en") === want.toLocaleLowerCase("en")) {
      drop("unchanged", ref);
      continue;
    }
    const key = `${exp.id}#${idx}`;
    if (seen.has(key)) {
      drop("duplicate", ref);
      continue;
    }
    const check = findUngrounded(rewritten, experienceEvidence(exp, profile.skills), postTerms);
    if (check.numbers.length) {
      drop("ungrounded_number", ref, check.numbers);
      continue;
    }
    if (check.postTerms.length) {
      drop("job_post_term", ref, [...check.postTerms, ...check.terms]);
      continue;
    }
    if (check.terms.length) {
      drop("ungrounded_term", ref, check.terms);
      continue;
    }
    seen.add(key);
    tailored.push({
      experience_id: exp.id,
      bullet_index: idx + 1,
      role: exp.role,
      company: exp.company,
      original: exp.bullets[idx], // the stored text, not Claude's copy
      rewritten,
    });
  }

  // Skills: "matched" must really be in the profile. Gaps are only ever displayed.
  const everything = buildEvidence([
    ...profile.skills,
    ...profile.experiences.flatMap((e) => [e.role, e.company, ...e.bullets]),
  ]);
  const uniq = (xs: string[]) => {
    const seenLower = new Set<string>();
    return xs
      .map((x) => normalizeNeedle(x))
      .filter((x) => x && !seenLower.has(x.toLocaleLowerCase("en")) && seenLower.add(x.toLocaleLowerCase("en")));
  };
  const missing = uniq(api.missing_skills);
  const missingLower = new Set(missing.map((m) => m.toLocaleLowerCase("en")));
  const matchedIn = uniq(api.matched_skills);
  const matched = matchedIn.filter((s) => {
    if (missingLower.has(s.toLocaleLowerCase("en"))) return false; // listed as both: it's a gap
    const words = tokens(s).filter((t) => !COMMON.has(t.lower));
    return words.length > 0 && words.every((t) => inEvidence(t.lower, everything));
  });

  // Title/company are only kept if they are really in the post.
  const hay = buildHaystack(postText);
  const fromPost = (v: string | null) => (v && isGrounded(v, hay) ? normalizeNeedle(v) : null);

  const reason_counts: MatchCheckStats["reason_counts"] = {};
  for (const d of dropped) reason_counts[d.reason] = (reason_counts[d.reason] ?? 0) + 1;

  const skills_dropped = matchedIn.length - matched.length;
  return {
    result: {
      job: { title: fromPost(api.job.title), company: fromPost(api.job.company) },
      match_score: api.match_score,
      matched_skills: matched,
      missing_skills: missing,
      tailored,
      dropped,
      skills_dropped,
    },
    stats: {
      bullets_returned: api.tailored.length,
      bullets_kept: tailored.length,
      skills_dropped,
      reason_counts,
    },
  };
}

/**
 * Terms in a user-edited bullet that aren't in that experience or the profile skills.
 * Used for a warning only: the user is the author of their own edit.
 */
export function checkEdit(text: string, exp: MatchExperience, skills: string[], postText: string, missingSkills: string[]): string[] {
  return flagged(findUngrounded(normalizeNeedle(text), experienceEvidence(exp, skills), buildPostTerms(postText, missingSkills)));
}