import { afterAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { bidiHtml, letterDate, letterHtml, regardingLine, validTimeZone, type LetterDoc } from "@/lib/export/html";
import { closeBrowser, htmlToPdf } from "@/lib/export/pdf";
import type { LetterLang } from "@/lib/letter/schema";
import { readLines, readPdf, squash, visualToLogicalRtl } from "./export-helpers";

// Letters rendered by real Chromium, then read back with pdf.js (what most PDF readers
// and ATS parsers use). Text must come out in LOGICAL order: the order it was written in.

afterAll(() => closeBrowser());

type Fixture = { greeting: string; paragraphs: string[]; sign_off: string };
const fixture = async (lang: LetterLang) =>
  JSON.parse(await readFile(new URL(`../fixtures/letter/letter-${lang}.json`, import.meta.url), "utf8")) as Fixture;

const DATE = new Date("2026-11-30T10:00:00Z");
const JOB = { title: "Senior Backend Engineer (Go)", company: "Rota Freight" };

async function render(lang: LetterLang, size: "a4" | "letter" = "a4") {
  const f = await fixture(lang);
  const doc: LetterDoc = {
    lang,
    body: [f.greeting, ...f.paragraphs, `${f.sign_off}\nLeyla Demir`].join("\n\n"),
    sender: { name: "Leyla Demir", email: "leyla@example.com", location: "Istanbul" },
    job: JOB,
    date: DATE,
    timeZone: "Europe/Istanbul",
  };
  const html = letterHtml(doc, size);
  return { f, html, pdf: await readPdf(await htmlToPdf(html, size)) };
}

describe("Arabic letter PDF", () => {
  it("lays out RTL with Latin runs isolated, like the letter page", async () => {
    const f = await fixture("ar");
    const html = letterHtml(
      { lang: "ar", body: f.paragraphs[0], sender: { name: null, email: null, location: null }, job: JOB, date: DATE },
      "a4",
    );
    expect(html).toContain(`<html lang="ar" dir="rtl">`);
    expect(html).toContain(`<bdi dir="ltr">Senior Backend Engineer (Go)</bdi>.`);
    expect(bidiHtml("بلغة Go.", true)).toBe(`بلغة <bdi dir="ltr">Go</bdi>.`);
  });

  it("extracts every paragraph in logical order, with Latin names, brackets and numbers intact", async () => {
    const { f, html, pdf } = await render("ar");
    expect(pdf.pages).toBe(1);
    expect(pdf.images).toBe(0);
    const text = squash((await readLines(await htmlToPdf(html, "a4"), "rtl")).join(" "));
    // every paragraph comes back exactly as written
    for (const p of [f.greeting, ...f.paragraphs, f.sign_off]) expect(text).toContain(squash(p));
    // the tricky spots, spelled out
    expect(text).toContain("لوظيفة Senior Backend Engineer (Go).");
    expect(text).toContain("من 820ms إلى 140ms");
    expect(text).toContain("فريق Rota Freight");
    expect(text).toContain("خبرة تزيد على ١٠ سنوات");
    expect(text).toContain(squash(regardingLine("ar", JOB)));
    expect(text).toContain(letterDate("ar", DATE, "Europe/Istanbul"));
    // and in reading order: regarding line, greeting, body, sign-off
    const at = (s: string) => text.indexOf(squash(s));
    expect(at(f.greeting)).toBeGreaterThan(at(regardingLine("ar", JOB)));
    expect(at(f.paragraphs[1])).toBeGreaterThan(at(f.paragraphs[0]));
    expect(at(f.sign_off)).toBeGreaterThan(at(f.paragraphs[3]));
  }, 60_000);

  it("maps every glyph back to its letter (no dotless skeletons from the font)", async () => {
    const { pdf } = await render("ar");
    // ٮ ں ی ڡ ٯ: what a font that draws letters as skeleton + dots extracts as
    expect(pdf.flat).not.toMatch(/[ٮںیڡٯ]/u);
    // the raw text holds the same letters as the letter (order aside)
    const letters = (s: string) => [...s.normalize("NFKC").replace(/[^\p{Script=Arabic}]/gu, "")].sort().join("");
    const f = await fixture("ar");
    const expected = letters([f.greeting, ...f.paragraphs, f.sign_off, regardingLine("ar", JOB), letterDate("ar", DATE, "Europe/Istanbul")].join(""));
    expect(letters(pdf.text)).toBe(expected);
  }, 60_000);
});

describe("English and Turkish letter PDFs", () => {
  it.each(["en", "tr"] as const)("%s: text, date and regarding line", async (lang) => {
    const { f, pdf } = await render(lang, "letter");
    for (const p of [f.greeting, ...f.paragraphs]) expect(pdf.flat).toContain(squash(p));
    expect(pdf.flat).toContain(squash(regardingLine(lang, JOB)));
    expect(pdf.flat).toContain(letterDate(lang, DATE, "Europe/Istanbul"));
    expect(pdf.size).toEqual([612, 792]);
  }, 60_000);
});

describe("visualToLogicalRtl (the test reader itself)", () => {
  it("turns a visual RTL line back into the written text", () => {
    // "أعمل في Kervan Logistics (Go) منذ 2021." as drawn left to right, one unit per glyph
    const visual = ".2021 ذنم Kervan Logistics (Go) يف لمعأ";
    expect(visualToLogicalRtl([...visual])).toBe("أعمل في Kervan Logistics (Go) منذ 2021.");
    // a mark stays on its letter; Arabic-Indic numbers read left to right
    expect(visualToLogicalRtl(["اً", "ي", "ل", "ا", "ح"])).toBe("حالياً");
    expect(visualToLogicalRtl([..."تاونس ١٠ ىلع"])).toBe("على ١٠ سنوات");
  });
});

describe("letter helpers", () => {
  it("formats the date in the letter's language", () => {
    expect(letterDate("en", DATE, "UTC")).toBe("30 November 2026");
    expect(letterDate("tr", DATE, "UTC")).toBe("30 Kasım 2026");
    expect(letterDate("ar", DATE, "UTC")).toMatch(/^30 نوفمبر 2026$/);
  });

  it("uses the user's time zone, and UTC for a bad one", () => {
    const late = new Date("2026-11-30T23:30:00Z");
    expect(letterDate("en", late, "Asia/Tokyo")).toBe("1 December 2026");
    expect(validTimeZone("Not/AZone")).toBe("UTC");
    expect(letterDate("en", late, "Not/AZone")).toBe("30 November 2026");
  });

  it("writes the regarding line per language, with or without a company", () => {
    expect(regardingLine("en", JOB)).toBe("Re: Senior Backend Engineer (Go) at Rota Freight");
    expect(regardingLine("tr", JOB)).toBe("Konu: Rota Freight – Senior Backend Engineer (Go) pozisyonu");
    expect(regardingLine("ar", { title: "Data Analyst", company: null })).toBe("الموضوع: وظيفة Data Analyst");
  });
});
