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

// ---------- tokens ----------

// Words, keeping inner . # + / & ' so "Node.js", "C#", "C++", "CI/CD", "R&D" stay whole.
const TOKEN_RE = /[\p{L}\p{N}](?:[\p{L}\p{N}.#+/&'’]*[\p{L}\p{N}#+])?/gu;
const NUMBER_RE = /\d+(?:[.,]\d+)*/g;
const SENTENCE_END = /[.!?:;•\n]\s*$/;

type Token = { text: string; lower: string; index: number };

function tokens(s: string): Token[] {
  const out: Token[] = [];
  for (const m of s.normalize("NFKC").matchAll(TOKEN_RE)) {
    const text = m[0].replace(/['’]s$/i, ""); // possessive: "Kervan's" -> "Kervan"
    if (text) out.push({ text, lower: text.toLocaleLowerCase("en"), index: m.index });
  }
  return out;
}

const numbers = (s: string) => [...s.normalize("NFKC").matchAll(NUMBER_RE)].map((m) => m[0].replace(/,/g, ""));

const isCapitalised = (t: string) => /^\p{Lu}/u.test(t);
/** iOS, PostgreSQL, gRPC, CI/CD, Node.js, C#, AWS, S3 */
const isOddShaped = (t: string) =>
  /\p{Ll}\p{Lu}/u.test(t) || /[.#+/&]/.test(t) || /\d/.test(t) || (t.length >= 2 && /^\p{Lu}+$/u.test(t));

// Ordinary words that are often capitalised in job posts (headings, line starts) but are
// not names. They never count as "a term from the job post".
const COMMON = new Set(
  `a an the and or but if of to in on at by for with from as into over under about after before
  we you our your they their it its this that these those who what which will can may must should
  is are be been being have has had do does did not no yes all any some more most other such per
  i me my he she his her them us also only very well new good great strong solid proven excellent
  requirements requirement responsibilities responsibility qualifications skills skill experience
  experienced nice plus bonus preferred required ideally role job team teams company candidate
  candidates position work working year years month months day days knowledge understanding ability
  build built building lead led leading manage managed managing develop developed developing
  design designed designing deliver delivered delivering ship shipped shipping own owned owning
  drive drove driving improve improved improving reduce reduced reducing increase increased
  create created creating implement implemented implementing maintain maintained maintaining
  support supported supporting collaborate collaborated collaborating partner partnered mentor
  mentored mentoring introduce introduced launch launched optimise optimised optimize optimized
  migrate migrated migrating write wrote writing test tested testing review reviewed using use used
  about us apply benefits salary remote hybrid office full time part contract location`
    .split(/\s+/)
    .filter(Boolean),
);

// ---------- evidence ----------

export type Evidence = { words: Set<string>; numbers: Set<string> };

export function buildEvidence(parts: (string | null | undefined)[]): Evidence {
  const words = new Set<string>();
  const nums = new Set<string>();
  for (const p of parts) {
    if (!p) continue;
    for (const t of tokens(p)) {
      words.add(t.lower);
      // "CI/CD" also grounds "CI" and "CD"; "Node.js" grounds "Node"
      for (const part of t.lower.split(/[./&]/)) if (part) words.add(part);
    }
    for (const n of numbers(p)) nums.add(n);
  }
  return { words, numbers: nums };
}

function inEvidence(lower: string, ev: Evidence): boolean {
  if (ev.words.has(lower)) return true;
  // plural tolerance: "APIs" <-> "API"
  if (lower.endsWith("s") && ev.words.has(lower.slice(0, -1))) return true;
  if (ev.words.has(`${lower}s`)) return true;
  // "CI/CD" is fine when both halves are there
  const parts = lower.split(/[/&]/).filter(Boolean);
  return parts.length > 1 && parts.every((p) => ev.words.has(p));
}

export function experienceEvidence(exp: MatchExperience, skills: string[]): Evidence {
  return buildEvidence([exp.role, exp.company, exp.period, ...exp.bullets, ...skills]);
}

/** Words that come from the job post: its names/tools, and every word of the missing skills. */
export type PostTerms = Set<string>;

export function buildPostTerms(postText: string, missingSkills: string[]): PostTerms {
  const out = new Set<string>();
  for (const t of tokens(postText)) {
    if ((isCapitalised(t.text) || isOddShaped(t.text)) && !COMMON.has(t.lower) && !/^\d+$/.test(t.text)) out.add(t.lower);
  }
  for (const skill of missingSkills) {
    for (const t of tokens(skill)) if (t.lower.length >= 2 && !COMMON.has(t.lower)) out.add(t.lower);
  }
  return out;
}

// ---------- the check for one sentence ----------

export type TermCheck = { numbers: string[]; terms: string[]; postTerms: string[] };

/** Every number / name-like word / job-post word in `text` that the evidence doesn't contain. */
export function findUngrounded(text: string, ev: Evidence, postTerms: PostTerms): TermCheck {
  const badNumbers = [...new Set(numbers(text).filter((n) => !ev.numbers.has(n)))];
  const terms: string[] = [];
  const fromPost: string[] = [];
  for (const t of tokens(text)) {
    if (t.text === "I" || /^\d+(?:[.,]\d+)*$/.test(t.text)) continue; // pure numbers: checked above
    const before = text.slice(0, t.index);
    const sentenceStart = before.trim() === "" || SENTENCE_END.test(before);
    const isPostTerm = postTerms.has(t.lower);
    const risky = isPostTerm || isOddShaped(t.text) || (isCapitalised(t.text) && !sentenceStart);
    if (!risky || inEvidence(t.lower, ev)) continue;
    (isPostTerm ? fromPost : terms).push(t.text);
  }
  return { numbers: badNumbers, terms: [...new Set(terms)], postTerms: [...new Set(fromPost)] };
}

const flagged = (c: TermCheck) => [...c.numbers, ...c.postTerms, ...c.terms];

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
