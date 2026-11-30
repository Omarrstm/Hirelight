import { normalizeNeedle } from "@/lib/cv/grounding";
import {
  COMMON,
  buildEvidence,
  findUngrounded,
  fold,
  isCapitalised,
  isOddShaped,
  prepare,
  tokens,
  type Evidence,
  type PostTerms,
  type Token,
  type TermOptions,
} from "@/lib/truth/terms";
import {
  LETTER_WORDS,
  languageWords,
  monthWords,
  combineNumberWords,
  numberWord,
  templateGreeting,
  type NumberWord,
  templateSignOff,
} from "./lexicon";
import type { DroppedSentence, LetterApi, LetterContext, LetterDropReason, LetterLang, VerifiedLetter } from "./schema";

// The truth rule for cover letters, enforced in code. Pure and deterministic.
//
// Every number (also spelled out, also in Arabic digits), date, company, tool and proper noun
// must come from the candidate's profile, their approved bullets, or the job's saved title and
// company. Missing skills are never mentioned. The job post is untrusted: its names don't count
// as evidence. A sentence that breaks a rule is dropped on its own; the rest of the letter stays.
//
// Known limit: an Arabic-script word can't be compared with a Latin source, so in Arabic only
// Latin-script words and numbers are checked (the prompt requires names in Latin script).

/** Above this share of dropped sentences the letter is not saved at all. */
export const MAX_DROPPED_RATIO = 0.5;
const MAX_SENTENCE = 600;

const PLACEHOLDER = /[[\]{}<>]|_{3,}|\b(?:XXX+|TBD|TODO)\b/;

// ---------- evidence ----------

export function letterEvidence(ctx: LetterContext): Evidence {
  const opts = { lang: ctx.lang };
  const p = ctx.profile;
  const periods = p.experiences.map((e) => e.period);
  const base = buildEvidence(
    [
      p.full_name,
      p.headline,
      p.location,
      ...p.languages,
      ...p.skills,
      ...p.experiences.flatMap((e) => [e.role, e.company, e.period, ...e.bullets]),
      ctx.job.title,
      ctx.job.company,
      ...monthWords(periods),
      ...languageWords(p.languages, fold),
      ...LETTER_WORDS,
    ],
    opts,
  );
  // Approved bullets count, except words the user added in an edit that were flagged then.
  for (const h of ctx.highlights) {
    const hev = buildEvidence([h.text], opts);
    const warned = buildEvidence(h.warnings, opts);
    for (const w of hev.words) if (!warned.words.has(w) || base.words.has(w)) base.words.add(w);
    for (const n of hev.numbers) if (!warned.numbers.has(n) || base.numbers.has(n)) base.numbers.add(n);
  }
  return base;
}

/**
 * Names and tools from the job post: odd-shaped words (AWS, CI/CD) and words capitalised in the
 * middle of a sentence. Sentence-initial words ("Keep", "Own") are ordinary prose, so a letter can
 * reuse them.
 */
export function letterPostTerms(postText: string, lang: LetterLang): PostTerms {
  const opts = { lang };
  const src = prepare(postText, opts);
  const out = new Set<string>();
  for (const t of tokens(src, opts)) {
    if (COMMON.has(t.lower) || /^\d+$/.test(t.text)) continue;
    const before = src.slice(0, t.index);
    const lineStart = before.trim() === "" || /[.!?:;•\n(·—-]\s*$/.test(before);
    if (isOddShaped(t.text) || (isCapitalised(t.text) && !lineStart)) out.add(t.lower);
  }
  return out;
}

// ---------- one sentence ----------

/** Folded words separated by single spaces, padded: " on call rotations ". Suffixes after ' dropped. */
const wordLine = (s: string) =>
  ` ${fold(prepare(s, { lang: "ar" }).replace(/['’]\p{Ll}+/gu, "")).replace(/[^\p{L}\p{N}#+]+/gu, " ").trim()} `;

// Generic words around a skill name ("AWS experience", "knowledge of Terraform"). "on" stays: "on-call".
const STRIP_EDGES = new Set([...COMMON, "hands", "practical", "proficiency", "familiarity", "background"]);
STRIP_EDGES.delete("on");

/** Missing skills the sentence mentions (whole phrase; short names like "Go" case-sensitively). */
export function missingSkillHits(sentence: string, missing: string[]): string[] {
  const hay = wordLine(sentence);
  const hits: string[] = [];
  for (const skill of missing) {
    const parts = wordLine(skill).trim().split(" ").filter(Boolean);
    while (parts.length && STRIP_EDGES.has(parts[0])) parts.shift();
    while (parts.length && STRIP_EDGES.has(parts[parts.length - 1])) parts.pop();
    if (!parts.length) continue;
    const phrase = parts.join(" ");
    if (parts.length === 1 && phrase.length <= 3) {
      // "Go", "AWS", "C#": the skill's own spelling as a whole word, so the verb "go" is fine
      const original = tokens(skill).find((t) => fold(t.text) === phrase)?.text ?? phrase;
      const esc = original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(?:^|[^\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, "u").test(prepare(sentence, { lang: "ar" }))) hits.push(skill);
      continue;
    }
    if (hay.includes(` ${phrase} `) || hay.includes(` ${phrase}s `)) hits.push(skill);
  }
  return hits;
}

// What may sit between two words of one number: a space or hyphen ("twenty-five", "yirmi beş"),
// "and" after hundred/thousand ("one hundred and five"), or a free-standing Arabic "و".
const JOIN = /^[\s-]+$/;
const JOIN_AND = /^\s+(?:and|و)\s+$/i;

/**
 * Spelled-out numbers ("eight", "twenty-five", "yirmi beş", "خمسة وعشرون") whose value isn't in
 * the evidence. Neighbouring number words are read as one number.
 */
export function badNumberWords(sentence: string, ev: Evidence, opts: TermOptions & { lang: LetterLang }): string[] {
  const src = prepare(sentence, opts);
  const out: string[] = [];
  type Part = { t: Token; w: NumberWord };
  let group: Part[] = [];

  const close = () => {
    const g = group;
    group = [];
    if (!g.length || g.every((p) => p.w.kind === "one")) return; // "one", "bir", "واحد" alone: not a claim
    const value = String(combineNumberWords(g.map((p) => p.w)));
    const spelledInSource = g.every((p) => ev.words.has(p.t.lower));
    if (ev.numbers.has(value) || spelledInSource) return;
    const first = g[0].t;
    const last = g[g.length - 1].t;
    out.push(src.slice(first.index, last.index + last.text.length));
  };

  for (const t of tokens(src, opts)) {
    // a free-standing connector inside a number: decided by the gap check on the next word
    if (group.length && (t.lower === "and" || t.lower === "و")) continue;
    const w = numberWord(t.text, opts.lang, fold);
    if (!w) {
      close();
      continue;
    }
    if (w.kind === "standalone") {
      close();
      group = [{ t, w }];
      close();
      continue;
    }
    const prev = group.at(-1);
    if (prev) {
      const gap = src.slice(prev.t.index + prev.t.text.length, t.index);
      // English "and" only after hundred/thousand; Arabic "و" joins any two parts ("خمسة و عشرون")
      const joined = JOIN.test(gap) || (JOIN_AND.test(gap) && (prev.w.kind === "scale" || gap.includes("و")));
      if (!joined) close();
    }
    group.push({ t, w });
  }
  close();
  return out;
}

export type SentenceProblem = { reason: LetterDropReason; terms: string[] };

export function checkSentence(sentence: string, ev: Evidence, post: PostTerms, ctx: Pick<LetterContext, "lang" | "missingSkills">): SentenceProblem | null {
  const opts = { lang: ctx.lang };
  const placeholder = sentence.match(PLACEHOLDER);
  const missing = missingSkillHits(sentence, ctx.missingSkills);
  const c = findUngrounded(sentence, ev, post, opts);
  const nums = [...c.numbers, ...badNumberWords(sentence, ev, opts)];
  const all = [...new Set([...(placeholder ? [placeholder[0]] : []), ...missing, ...nums, ...c.postTerms, ...c.terms])].slice(0, 12);
  if (placeholder) return { reason: "placeholder", terms: all };
  if (missing.length) return { reason: "missing_skill", terms: all };
  if (nums.length) return { reason: "ungrounded_number", terms: all };
  if (c.postTerms.length) return { reason: "job_post_term", terms: all };
  if (c.terms.length) return { reason: "ungrounded_term", terms: all };
  return null;
}

// ---------- sentences ----------

export function splitSentences(text: string, lang: LetterLang): string[] {
  const seg = new Intl.Segmenter(lang, { granularity: "sentence" });
  return [...seg.segment(text)].map((s) => s.segment.trim()).filter(Boolean);
}

// ---------- the whole reply ----------

export type LetterCheck = {
  letter: VerifiedLetter;
  dropped: DroppedSentence[];
  stats: { sentences: number; kept: number };
  /** Too much was dropped: don't save, ask the user to try again. */
  failed: boolean;
};

export function verifyLetter(api: LetterApi, ctx: LetterContext): LetterCheck {
  const ev = letterEvidence(ctx);
  const post = letterPostTerms(ctx.postText, ctx.lang);
  const dropped: DroppedSentence[] = [];
  let sentences = 0;
  let kept = 0;

  const paragraphs: string[] = [];
  for (const raw of api.paragraphs) {
    const keep: string[] = [];
    for (const s of splitSentences(normalizeNeedle(raw), ctx.lang)) {
      sentences++;
      const problem = checkSentence(s, ev, post, ctx);
      if (problem) dropped.push({ ...problem, sentence: s.slice(0, MAX_SENTENCE) });
      else {
        keep.push(s);
        kept++;
      }
    }
    if (keep.length) paragraphs.push(keep.join(" "));
  }

  // Greeting and sign-off: replaced by a template (not dropped) when they don't pass.
  let greeting = normalizeNeedle(api.greeting);
  const gProblem = greeting ? checkSentence(greeting, ev, post, ctx) : { reason: "placeholder" as const, terms: [] };
  if (gProblem) {
    dropped.push({ reason: "greeting_replaced", sentence: greeting.slice(0, MAX_SENTENCE), terms: gProblem.terms });
    greeting = templateGreeting(ctx.lang, ctx.tone, ctx.job.company);
  }

  let signOff = normalizeNeedle(api.sign_off);
  const nameParts = fold(ctx.profile.full_name ?? "").split(/[^\p{L}]+/u).filter((w) => w.length >= 2);
  const signWords = new Set(fold(signOff).split(/[^\p{L}]+/u));
  const sProblem = signOff ? checkSentence(signOff, ev, post, ctx) : { reason: "placeholder" as const, terms: [] };
  const hasName = nameParts.some((w) => signWords.has(w));
  if (sProblem || hasName) {
    dropped.push({ reason: "sign_off_replaced", sentence: signOff.slice(0, MAX_SENTENCE), terms: sProblem?.terms ?? [] });
    signOff = templateSignOff(ctx.lang, ctx.tone);
  }

  const failed = paragraphs.length < 2 || sentences === 0 || (sentences - kept) / sentences > MAX_DROPPED_RATIO;
  return { letter: { greeting, paragraphs, sign_off: signOff }, dropped, stats: { sentences, kept }, failed };
}

/** The stored letter text: greeting, paragraphs, sign-off and the profile name (added by code). */
export function composeBody(letter: VerifiedLetter, fullName: string | null): string {
  const name = fullName?.trim();
  return [letter.greeting, ...letter.paragraphs, name ? `${letter.sign_off}\n${name}` : letter.sign_off].join("\n\n");
}

/**
 * Terms in a user-edited letter that aren't backed by the profile, approved bullets or the job.
 * Used for a warning only: the user is the author of their own edit.
 */
export function checkLetterEdit(body: string, ctx: LetterContext): string[] {
  const ev = letterEvidence(ctx);
  const post = letterPostTerms(ctx.postText, ctx.lang);
  const out = new Set<string>();
  for (const line of body.split(/\n+/)) {
    for (const s of splitSentences(normalizeNeedle(line), ctx.lang)) {
      for (const t of checkSentence(s, ev, post, ctx)?.terms ?? []) out.add(t);
    }
  }
  return [...out].slice(0, 20);
}
