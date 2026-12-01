import { readFileSync } from "node:fs";
import path from "node:path";
import { bidiParts } from "@/lib/letter/bidi";
import type { LetterLang } from "@/lib/letter/schema";
import type { CvDoc } from "./cv";

// Print HTML for the PDF exports. Everything is self-contained: fonts are inlined as data
// URLs and a CSP blocks scripts and every network request, so user text can't fetch or
// run anything. All text goes through esc().

export const PAPER_SIZES = ["a4", "letter"] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

const MARGIN: Record<PaperSize, string> = { a4: "18mm 18mm 20mm", letter: "0.7in 0.75in 0.8in" };

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// ---------- fonts (OFL, see fonts/OFL-*.txt) ----------
// Read from the source tree at runtime; next.config.ts traces this folder into the function.
const FONT_DIR = path.join(process.cwd(), "src", "lib", "export", "fonts");
const FACES: { family: string; file: string; weight: number }[] = [400, 600, 700].flatMap((w) => [
  { family: "HL Inter", file: `inter-latin-${w}-normal.woff2`, weight: w },
  { family: "HL Inter Ext", file: `inter-latin-ext-${w}-normal.woff2`, weight: w },
  // Not Noto Sans Arabic (the web page's face): its builds draw dotted letters as a skeleton
  // plus separate dots, so PDF text extraction loses the dots (ب comes out as ٮ). IBM Plex
  // Sans Arabic maps every glyph back to its letter.
  { family: "HL Arabic", file: `ibm-plex-sans-arabic-arabic-${w}-normal.woff2`, weight: w },
]);

let fontCss: string | null = null;
function fonts(): string {
  fontCss ??= FACES.map(
    (f) =>
      `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:normal;font-display:block;` +
      `src:url(data:font/woff2;base64,${readFileSync(path.join(FONT_DIR, f.file)).toString("base64")}) format("woff2")}`,
  ).join("\n");
  return fontCss;
}

// Glyphs missing from one subset fall through to the next family, per character.
const LATIN_STACK = `"HL Inter","HL Inter Ext","HL Arabic",sans-serif`;
const ARABIC_STACK = `"HL Arabic","HL Inter","HL Inter Ext",sans-serif`;

const CSP = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src 'none'; script-src 'none'`;

function page(opts: { lang: string; dir: "ltr" | "rtl"; title: string; size: PaperSize; css: string; body: string }): string {
  return `<!doctype html>
<html lang="${esc(opts.lang)}" dir="${opts.dir}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<title>${esc(opts.title)}</title>
<style>
${fonts()}
@page{size:${opts.size === "a4" ? "A4" : "Letter"};margin:${MARGIN[opts.size]}}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact}
body{margin:0;color:#1d1b2e;font-family:${opts.dir === "rtl" ? ARABIC_STACK : LATIN_STACK}}
${opts.css}
</style>
</head>
<body>
${opts.body}
</body>
</html>`;
}

/** Text in an RTL document, with every Latin run isolated (same rule as <BidiText>). */
export function bidiHtml(text: string, rtl: boolean): string {
  if (!rtl) return esc(text);
  return bidiParts(text)
    .map((p) => (p.isolate ? `<bdi dir="ltr">${esc(p.text)}</bdi>` : esc(p.text)))
    .join("");
}

// ---------- CV ----------
// Single column, real text, standard headings, no tables/columns/images: what ATS parsers read best.
const CV_CSS = `
body{font-size:10.5pt;line-height:1.45}
header{margin-bottom:14pt}
h1{font-size:20pt;font-weight:700;margin:0;letter-spacing:-0.2pt}
.headline{font-size:11.5pt;font-weight:600;margin:2pt 0 0;color:#3b3858}
.contact{font-size:10pt;margin:3pt 0 0;color:#4a4766}
h2{font-size:11.5pt;font-weight:700;letter-spacing:0.2pt;margin:14pt 0 6pt;padding-bottom:3pt;border-bottom:0.75pt solid #9a97b0}
.job{margin:0 0 9pt}
.job-head{break-inside:avoid;break-after:avoid;margin:0}
.role{font-weight:600}
.period{color:#4a4766}
ul{margin:3pt 0 0;padding-inline-start:14pt}
li{margin:0 0 2pt}
p.list{margin:0}
`;

export function cvTitle(doc: CvDoc): string {
  return doc.name ? `${doc.name} – CV` : "CV";
}

export function cvHtml(doc: CvDoc, size: PaperSize): string {
  const auto = (s: string) => `<span dir="auto">${esc(s)}</span>`;
  const head = [
    `<h1 dir="auto">${esc(doc.name ?? "")}</h1>`,
    doc.headline ? `<p class="headline" dir="auto">${esc(doc.headline)}</p>` : "",
    doc.contact.length ? `<p class="contact">${doc.contact.map(auto).join(" · ")}</p>` : "",
  ].join("");

  const jobs = doc.experiences
    .map((e) => {
      const title = [e.role && `<span class="role">${auto(e.role)}</span>`, e.company && auto(e.company)].filter(Boolean).join(" — ");
      const period = e.period ? ` · <span class="period">${esc(e.period)}</span>` : "";
      const bullets = e.bullets.length ? `<ul>${e.bullets.map((b) => `<li dir="auto">${esc(b.text)}</li>`).join("")}</ul>` : "";
      return `<div class="job"><p class="job-head">${title}${period}</p>${bullets}</div>`;
    })
    .join("");

  const sections = [
    `<header>${head}</header>`,
    doc.experiences.length ? `<section><h2>Experience</h2>${jobs}</section>` : "",
    doc.skills.length ? `<section><h2>Skills</h2><p class="list">${doc.skills.map(auto).join(", ")}</p></section>` : "",
    doc.languages.length ? `<section><h2>Languages</h2><p class="list">${doc.languages.map(auto).join(", ")}</p></section>` : "",
  ].join("\n");

  return page({ lang: "en", dir: "ltr", title: cvTitle(doc), size, css: CV_CSS, body: sections });
}

// ---------- cover letter ----------
export type LetterDoc = {
  lang: LetterLang;
  body: string;
  sender: { name: string | null; email: string | null; location: string | null };
  job: { title: string; company: string | null };
  date: Date;
  /** IANA zone the date is shown in (the user's browser zone); invalid or missing = UTC. */
  timeZone?: string | null;
};

const LOCALE: Record<LetterLang, string> = { en: "en-GB", tr: "tr-TR", ar: "ar-u-nu-latn" };

export function validTimeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

export function letterDate(lang: LetterLang, date: Date, timeZone?: string | null): string {
  return new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: "long", timeZone: validTimeZone(timeZone) }).format(date);
}

/** "Re: {title} at {company}" in the letter's language. */
export function regardingLine(lang: LetterLang, job: { title: string; company: string | null }): string {
  const t = job.title.trim();
  const c = job.company?.trim();
  if (lang === "tr") return c ? `Konu: ${c} – ${t} pozisyonu` : `Konu: ${t} pozisyonu`;
  if (lang === "ar") return c ? `الموضوع: وظيفة ${t} لدى ${c}` : `الموضوع: وظيفة ${t}`;
  return c ? `Re: ${t} at ${c}` : `Re: ${t}`;
}

const LETTER_CSS = `
body{font-size:11pt;line-height:1.6}
html[dir=rtl] body{font-size:11.5pt;line-height:1.85}
.from{margin:0 0 16pt}
.name{font-size:17pt;font-weight:700;margin:0}
.contact{font-size:10pt;color:#4a4766;margin:2pt 0 0}
.date{margin:0 0 10pt}
.re{font-weight:600;margin:0 0 16pt}
.body p{margin:0 0 10pt;white-space:pre-line}
`;

export function letterTitle(doc: LetterDoc): string {
  const who = doc.sender.name?.trim();
  return [who, "Cover letter", doc.job.company?.trim() || doc.job.title.trim()].filter(Boolean).join(" – ");
}

export function letterHtml(doc: LetterDoc, size: PaperSize): string {
  const rtl = doc.lang === "ar";
  const contact = [doc.sender.email, doc.sender.location].map((s) => s?.trim()).filter((s): s is string => !!s);
  const from = [
    doc.sender.name?.trim() ? `<p class="name">${bidiHtml(doc.sender.name.trim(), rtl)}</p>` : "",
    contact.length ? `<p class="contact">${contact.map((c) => bidiHtml(c, rtl)).join(" · ")}</p>` : "",
  ].join("");
  const paras = doc.body
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${bidiHtml(p.trim(), rtl)}</p>`)
    .join("\n");
  const body = [
    from ? `<div class="from">${from}</div>` : "",
    `<p class="date">${esc(letterDate(doc.lang, doc.date, doc.timeZone))}</p>`,
    `<p class="re">${bidiHtml(regardingLine(doc.lang, doc.job), rtl)}</p>`,
    `<div class="body">${paras}</div>`,
  ].join("\n");
  return page({ lang: doc.lang, dir: rtl ? "rtl" : "ltr", title: letterTitle(doc), size, css: LETTER_CSS, body });
}
