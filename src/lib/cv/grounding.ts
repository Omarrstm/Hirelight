import type { CvExtraction } from "./schema";

// "Nothing appears that isn't in the CV", enforced in code at runtime.
// Every string Claude returns must be found in the extracted CV text. The only
// differences allowed are layout ones (whitespace, line wraps, quote/dash glyphs,
// bullet symbols). Case must match, so a "fixed" capitalisation is caught too.

const ZERO_WIDTH = /[​-‍⁠﻿­]/g; // incl. soft hyphen
const SINGLE_QUOTES = /[‘’‚‛′`´]/g;
const DOUBLE_QUOTES = /[“”„‟″]/g;
const DASHES = /[‐-―−]/g;
const LEADING_BULLET = /^[ \t]*[•●▪◦‣∙■□►▶✓✔➢➤*·-][ \t]+/gmu;

function normalizeGlyphs(s: string): string {
  return s
    .normalize("NFKC")
    .replace(ZERO_WIDTH, "")
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, "-");
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Normalized views of the source text. A word broken by a line-end hyphen
 * ("manag-\nement") may legitimately come back as either "management" or
 * "manag-ement"/"full-stack", so we keep a joined and an unjoined view.
 */
export function buildHaystack(source: string): string[] {
  const base = normalizeGlyphs(source).replace(LEADING_BULLET, "");
  const joined = base.replace(/(\p{L})-[ \t]*\r?\n[ \t]*(\p{L})/gu, "$1$2");
  const hyphenKept = base.replace(/(\p{L})-[ \t]*\r?\n[ \t]*(\p{L})/gu, "$1-$2");
  return [...new Set([collapse(base), collapse(joined), collapse(hyphenKept)])];
}

export function normalizeNeedle(value: string): string {
  return collapse(normalizeGlyphs(value).replace(LEADING_BULLET, ""));
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Whole-word match: "Java" is NOT grounded by "JavaScript", "Go" not by "Good". */
function containsAsWords(hay: string, needle: string): boolean {
  const startsWord = WORD_CHAR.test(needle[0]);
  const endsWord = WORD_CHAR.test(needle[needle.length - 1]);
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
    const before = i > 0 ? hay[i - 1] : "";
    const after = hay[i + needle.length] ?? "";
    if ((!startsWord || !before || !WORD_CHAR.test(before)) && (!endsWord || !after || !WORD_CHAR.test(after))) {
      return true;
    }
  }
  return false;
}

export function isGrounded(value: string, haystack: string[]): boolean {
  const needle = normalizeNeedle(value);
  if (!needle) return false;
  return haystack.some((h) => containsAsWords(h, needle));
}

export type DroppedItem = { field: string; value: string };
export type GroundingResult = {
  result: CvExtraction;
  dropped: DroppedItem[];
  checked: number;
  /** True when so much failed that the whole parse should be treated as failed. */
  failed: boolean;
};

export const MAX_DROPPED_RATIO = 0.5;

export function verifyGrounding(extraction: CvExtraction, source: string): GroundingResult {
  const hay = buildHaystack(source);
  const dropped: DroppedItem[] = [];
  let checked = 0;

  const keep = (field: string, value: string) => {
    checked++;
    if (isGrounded(value, hay)) return true;
    dropped.push({ field, value });
    return false;
  };
  const scalar = (field: keyof CvExtraction & string) => {
    const v = extraction[field] as string | null;
    return v !== null && keep(field, v) ? v : null;
  };
  const list = (field: string, values: string[]) => values.filter((v) => keep(field, v));

  const experiences: CvExtraction["experiences"] = [];
  for (const e of extraction.experiences) {
    // A role is only kept when BOTH its title and its company are in the source.
    const roleOk = keep("experience.role", e.role);
    const companyOk = keep("experience.company", e.company);
    if (!roleOk || !companyOk) {
      // Count its bullets as dropped too: they'd have nowhere to go.
      for (const b of e.bullets) {
        checked++;
        dropped.push({ field: "experience.bullet", value: b });
      }
      continue;
    }
    experiences.push({
      role: e.role,
      company: e.company,
      // A date that isn't in the source is dropped (left blank), never kept.
      start_date: e.start_date !== null && keep("experience.start_date", e.start_date) ? e.start_date : null,
      end_date: e.end_date !== null && keep("experience.end_date", e.end_date) ? e.end_date : null,
      bullets: list("experience.bullet", e.bullets),
    });
  }

  const result: CvExtraction = {
    full_name: scalar("full_name"),
    headline: scalar("headline"),
    email: scalar("email"),
    location: scalar("location"),
    languages: list("languages", extraction.languages),
    experiences,
    skills: list("skills", extraction.skills),
  };

  return {
    result,
    dropped,
    checked,
    failed: checked > 0 && dropped.length / checked > MAX_DROPPED_RATIO,
  };
}
