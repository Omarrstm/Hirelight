// The token/evidence core of the truth rule, shared by job match (verify.ts) and cover
// letters (letter/verify.ts). Pure and deterministic.
//
// Called without `lang` it behaves exactly as the job-match checker always has (English).
// With `lang` (cover letters) it also:
//   - reads Arabic-Indic / Persian digits as 0-9 before the number check,
//   - drops any lowercase suffix after an apostrophe: "VYBE’yi" -> "VYBE", "I'm" -> "I",
//   - compares folded words: "İzmir" = "Izmir", "Türkiye" = "Turkiye",
//   - accepts a Turkish suffix glued to a known word ("İngilizcede"),
//   - in Arabic (no capital letters) treats EVERY Latin-script word as a name to check.

export type TermLang = "en" | "tr" | "ar";
export type TermOptions = { lang?: TermLang };

// Words, keeping inner . # + / & ' so "Node.js", "C#", "C++", "CI/CD", "R&D" stay whole.
const TOKEN_RE = /[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}.#+/&'’]*[\p{L}\p{M}\p{N}#+])?/gu;
const NUMBER_RE = /\d+(?:[.,]\d+)*/g;
const SENTENCE_END = /[.!?:;•\n]\s*$/;
const ARABIC_SCRIPT = /\p{Script=Arabic}+/gu;

export type Token = { text: string; lower: string; index: number };

// ---------- normalising ----------

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits -> 0-9; Arabic decimal/thousands/percent signs. Length-preserving. */
export function normalizeDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/٬/g, ",")
    .replace(/٪/g, "%");
}

/** Case- and accent-insensitive form: "İzmir" -> "izmir", "Türkçe" -> "turkce", "أربع" -> "اربع". */
export function fold(s: string): string {
  return s
    .replace(/İ/g, "I")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("en");
}

/** The text every check in language mode runs on (and whose indexes tokens refer to). */
export const prepare = (s: string, opts: TermOptions = {}) => (opts.lang ? normalizeDigits(s.normalize("NFKC")) : s.normalize("NFKC"));

export function tokens(s: string, opts: TermOptions = {}): Token[] {
  const out: Token[] = [];
  const suffix = opts.lang ? /['’]\p{Ll}+$/u : /['’]s$/i; // possessive / Turkish suffix / contraction
  for (const m of prepare(s, opts).matchAll(TOKEN_RE)) {
    const text = m[0].replace(suffix, "");
    if (!text) continue;
    out.push({ text, lower: opts.lang ? fold(text) : text.toLocaleLowerCase("en"), index: m.index });
  }
  return out;
}

export const numbers = (s: string, opts: TermOptions = {}) =>
  [...prepare(s, opts).matchAll(NUMBER_RE)].map((m) => m[0].replace(/,/g, ""));

export const isCapitalised = (t: string) => /^\p{Lu}/u.test(t);
/** iOS, PostgreSQL, gRPC, CI/CD, Node.js, C#, AWS, S3 */
export const isOddShaped = (t: string) =>
  /\p{Ll}\p{Lu}/u.test(t) || /[.#+/&]/.test(t) || /\d/.test(t) || (t.length >= 2 && /^\p{Lu}+$/u.test(t));

// Ordinary words that are often capitalised in job posts (headings, line starts) but are
// not names. They never count as "a term from the job post".
export const COMMON = new Set(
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

export function buildEvidence(parts: (string | null | undefined)[], opts: TermOptions = {}): Evidence {
  const words = new Set<string>();
  const nums = new Set<string>();
  for (const p of parts) {
    if (!p) continue;
    for (const t of tokens(p, opts)) {
      words.add(t.lower);
      // "CI/CD" also grounds "CI" and "CD"; "Node.js" grounds "Node"
      for (const part of t.lower.split(/[./&]/)) if (part) words.add(part);
    }
    for (const n of numbers(p, opts)) nums.add(n);
  }
  return { words, numbers: nums };
}

export function mergeEvidence(...evs: Evidence[]): Evidence {
  return {
    words: new Set(evs.flatMap((e) => [...e.words])),
    numbers: new Set(evs.flatMap((e) => [...e.numbers])),
  };
}

export function inEvidence(lower: string, ev: Evidence, opts: TermOptions & { oddShaped?: boolean } = {}): boolean {
  if (ev.words.has(lower)) return true;
  // plural tolerance: "APIs" <-> "API"
  if (lower.endsWith("s") && ev.words.has(lower.slice(0, -1))) return true;
  if (ev.words.has(`${lower}s`)) return true;
  // "CI/CD" is fine when both halves are there
  const parts = lower.split(/[/&]/).filter(Boolean);
  if (parts.length > 1 && parts.every((p) => ev.words.has(p))) return true;
  // Turkish: a short suffix glued to a known word ("ingilizcede", "turkceyi"). Never for
  // odd-shaped names: "RotaTrack" is not "Rota" + a suffix.
  if (opts.lang === "tr" && !opts.oddShaped) {
    for (let cut = lower.length - 1; cut >= Math.max(3, lower.length - 4); cut--) {
      if (ev.words.has(lower.slice(0, cut)) && /^\p{L}+$/u.test(lower.slice(cut))) return true;
    }
  }
  return false;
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
export function findUngrounded(text: string, ev: Evidence, postTerms: PostTerms, opts: TermOptions = {}): TermCheck {
  const src = prepare(text, opts);
  const badNumbers = [...new Set(numbers(src, opts).filter((n) => !ev.numbers.has(n)))];
  const terms: string[] = [];
  const fromPost: string[] = [];
  // Arabic has no capitals: check every Latin-script word. Arabic-script words can't be
  // checked against a Latin source, so names must be written in Latin (the prompt says so).
  const arabic = opts.lang === "ar";
  const checked = arabic ? src.replace(ARABIC_SCRIPT, (m) => " ".repeat(m.length)) : src;
  for (const t of tokens(checked, opts)) {
    if (t.text === "I" || /^\d+(?:[.,]\d+)*$/.test(t.text)) continue; // pure numbers: checked above
    const before = checked.slice(0, t.index);
    const sentenceStart = before.trim() === "" || SENTENCE_END.test(before);
    const isPostTerm = postTerms.has(t.lower);
    const odd = isOddShaped(t.text);
    const risky = arabic || isPostTerm || odd || (isCapitalised(t.text) && !sentenceStart);
    if (!risky || inEvidence(t.lower, ev, { ...opts, oddShaped: odd })) continue;
    (isPostTerm ? fromPost : terms).push(t.text);
  }
  return { numbers: badNumbers, terms: [...new Set(terms)], postTerms: [...new Set(fromPost)] };
}

export const flagged = (c: TermCheck) => [...c.numbers, ...c.postTerms, ...c.terms];
