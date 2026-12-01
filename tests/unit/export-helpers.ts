import { extractText, getDocumentProxy } from "unpdf";
import type { LetterProfile } from "@/lib/letter/schema";
import type { CvApproval } from "@/lib/export/cv";
import { EXP_IDS, KERVAN_1, KERVAN_2, KERVAN_3, PAZAR_1, sampleProfile } from "./match-helpers";

export const APPROVED_1 =
  "Led the move of the shipment-tracking monolith to Go microservices, cutting deploy time from 40 minutes to 6 minutes";
/** Approved once, but the profile bullet was edited afterwards: must NOT be exported. */
export const STALE_APPROVED = "ZZSTALE Cut p95 latency from 820ms to 140ms with a redesigned cache layer";
/** A suggestion the user never approved: must never be exported. */
export const UNAPPROVED = "ZZUNAPPROVED Coached three junior engineers";

/** The sample-CV profile with header fields, as loadLetterProfile returns it. */
export async function cvProfile(): Promise<LetterProfile> {
  const p = await sampleProfile();
  return {
    full_name: "Leyla Demir",
    headline: "Senior Backend Engineer",
    email: "leyla@example.com",
    location: "Istanbul",
    languages: ["Turkish", "English", "Arabic"],
    skills: p.skills,
    experiences: p.experiences,
  };
}

/** Approvals as loadApprovedBullets returns them (only rows with accepted_text). */
export function approvals(): CvApproval[] {
  return [
    { experience_id: EXP_IDS[0], bullet_index: 1, original: KERVAN_1, accepted_text: APPROVED_1 },
    // approved against an older wording of bullet 2
    { experience_id: EXP_IDS[0], bullet_index: 2, original: `${KERVAN_2} (old wording)`, accepted_text: STALE_APPROVED },
  ];
}

export { KERVAN_1, KERVAN_2, KERVAN_3, PAZAR_1 };

const squash = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();

export type PdfInfo = { text: string; flat: string; pages: number; size: [number, number]; images: number };

export async function readPdf(bytes: Uint8Array): Promise<PdfInfo> {
  const raw = new TextDecoder("latin1").decode(bytes);
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const page = await pdf.getPage(1);
  const [x0, y0, x1, y1] = page.view;
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  return {
    text,
    flat: squash(text),
    pages: totalPages,
    size: [Math.round(x1 - x0), Math.round(y1 - y0)],
    images: (raw.match(/\/Subtype\s*\/Image/g) ?? []).length,
  };
}

export { squash };

// ---------------------------------------------------------------------------
// Reading an RTL PDF the way a bidi-aware reader (Acrobat, PDF viewers, copy & paste) does.
// PDF stores glyphs in VISUAL order (Chrome also marks the reversed runs with /ReversedChars).
// pdf.js' extractText() returns raw drawing order, which for Arabic is visual order, so it
// can't tell a correct PDF from a broken one. Here: rebuild each line left to right from glyph
// positions, then apply the Unicode bidi rule for an RTL paragraph in reverse (reverse the
// line, then turn the left-to-right runs back around). If the PDF has the right characters in
// the right visual order, this gives back exactly the text that was written.
// ---------------------------------------------------------------------------

// Left-to-right material: Latin letters and digits (European and Arabic-Indic numbers both
// run left to right inside Arabic text).
const isLtr = (u: string) => /[\p{Script=Latin}\p{Nd}]/u.test(u);
const isNeutral = (u: string) => !/[\p{L}\p{Nd}]/u.test(u);
const isBracket = (u: string) => u === "(" || u === ")";

/**
 * One visual line (left to right) -> logical order for an RTL paragraph.
 * Each unit is one glyph's text with its combining marks, or a whole RTL item pdf.js already
 * put in logical order. Units are never split, so ligatures and marks stay with their letter.
 */
export function visualToLogicalRtl(units: string[]): string {
  const r = [...units].reverse();
  // a bracket belongs to the left-to-right run it touches ("(Go)")
  const ltrish = (i: number) => isLtr(r[i]) || (isBracket(r[i]) && ((i > 0 && isLtr(r[i - 1])) || (i + 1 < r.length && isLtr(r[i + 1]))));
  const out: string[] = [];
  for (let i = 0; i < r.length; ) {
    if (!ltrish(i)) {
      out.push(r[i++]);
      continue;
    }
    // a left-to-right run: LTR units plus the neutrals (spaces, ".", "-") between them
    let last = i;
    for (let k = i + 1; k < r.length && (ltrish(k) || isNeutral(r[k])); k++) if (ltrish(k)) last = k;
    out.push(...r.slice(i, last + 1).reverse());
    i = last + 1;
  }
  return out.map((u) => u.normalize("NFKC")).join("");
}

type Glyph = { str: string; x: number; y: number; w: number; rtl: boolean };
type Unit = { text: string; x: number; w: number };
const MARKS_ONLY = /^\p{M}+$/u;
const isMarkItem = (g: Glyph) => MARKS_ONLY.test(g.str.trim());

/** Visual units of one line: LTR items split per character, RTL items whole, marks on their letter. */
function lineUnits(line: Glyph[], dir: "ltr" | "rtl"): string[] {
  const bases: Unit[] = [];
  const marks: Glyph[] = [];
  for (const g of line) {
    // Chrome may emit a mark as its own zero-width item, sometimes as " ُ" (space + mark)
    if (isMarkItem(g)) marks.push({ ...g, str: g.str.trim() });
    else if (g.rtl || dir === "ltr") bases.push({ text: g.str, x: g.x, w: g.w });
    else [...g.str].forEach((c, i, all) => bases.push({ text: c, x: g.x + (g.w * i) / all.length, w: g.w / all.length }));
  }
  bases.sort((a, b) => a.x - b.x);
  // a mark goes on the letter it's drawn over (nearest centre)
  for (const m of marks) {
    const mc = m.x + m.w / 2;
    let best: Unit | null = null;
    for (const b of bases) if (b.text.trim() && (!best || Math.abs(b.x + b.w / 2 - mc) < Math.abs(best.x + best.w / 2 - mc))) best = b;
    if (best) best.text += m.str;
  }
  // a space only where the PDF has a space glyph or a visible gap
  const units: string[] = [];
  let end = -Infinity;
  for (const b of bases) {
    if (units.length && b.x - end > 1.5 && !/\s$/.test(units[units.length - 1]) && !/^\s/.test(b.text)) units.push(" ");
    units.push(b.text);
    end = Math.max(end, b.x + b.w);
  }
  return units;
}

/** All text of the PDF as lines, in reading order. RTL lines go through visualToLogicalRtl. */
export async function readLines(bytes: Uint8Array, dir: "ltr" | "rtl"): Promise<string[]> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const out: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent({ disableNormalization: true });
    const glyphs: Glyph[] = [];
    for (const it of tc.items) {
      if (!("str" in it) || !it.str) continue;
      glyphs.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, rtl: it.dir === "rtl" });
    }
    // group letters into lines by baseline (top to bottom); marks sit above or below the
    // baseline, so each goes to the nearest line
    const lines: Glyph[][] = [];
    for (const g of glyphs.filter((g) => !isMarkItem(g)).sort((a, b) => b.y - a.y)) {
      const line = lines.find((l) => Math.abs(l[0].y - g.y) < 3);
      if (line) line.push(g);
      else lines.push([g]);
    }
    for (const m of glyphs.filter(isMarkItem)) {
      const near = lines.reduce<Glyph[] | null>((best, l) => (!best || Math.abs(l[0].y - m.y) < Math.abs(best[0].y - m.y) ? l : best), null);
      near?.push(m);
    }
    for (const line of lines) {
      const units = lineUnits(line, dir);
      const text = dir === "rtl" ? visualToLogicalRtl(units) : units.join("").normalize("NFKC");
      out.push(text.replace(/\s+/g, " ").trim());
    }
  }
  return out.filter(Boolean);
}
