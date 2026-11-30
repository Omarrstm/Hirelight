import type { PartialDate } from "./schema";

// Turns a CV date exactly as written ("Mar 2021", "06/2019", "2018", "Present")
// into a PartialDate. Deterministic, so the model never reformats dates. If the
// text doesn't clearly give a month, we keep only the year. If nothing parses,
// the result is "unknown" and the form asks the user, showing the original text.

export type ParsedCvDate =
  | { kind: "present" }
  | { kind: "date"; value: PartialDate }
  | { kind: "unknown" };

// "Present" / "Current" / "Now", plus the Turkish and Arabic words, since the app supports both.
const PRESENT = new Set([
  "present", "current", "currently", "now", "today", "ongoing", "to date", "till date",
  "halen", "günümüz", "şimdi", "devam ediyor", "hâlâ", "hala",
  "الآن", "حاليا", "حالياً", "حتى الآن", "الحاضر",
]);

const MONTHS: Record<string, number> = {};
const addMonths = (names: string[][]) =>
  names.forEach((aliases, i) => aliases.forEach((a) => (MONTHS[a] = i + 1)));
addMonths([
  ["jan", "january", "ocak", "oca"],
  ["feb", "february", "şubat", "şub", "subat"],
  ["mar", "march", "mart"],
  ["apr", "april", "nisan", "nis"],
  ["may", "mayıs", "mayis"],
  ["jun", "june", "haziran", "haz"],
  ["jul", "july", "temmuz", "tem"],
  ["aug", "august", "ağustos", "ağu", "agustos"],
  ["sep", "sept", "september", "eylül", "eyl", "eylul"],
  ["oct", "october", "ekim", "eki"],
  ["nov", "november", "kasım", "kas", "kasim"],
  ["dec", "december", "aralık", "ara", "aralik"],
]);

const validYear = (y: number) => y >= 1950 && y <= 2099;
const mm = (m: number) => String(m).padStart(2, "0");
const date = (y: number, m?: number): ParsedCvDate =>
  validYear(y)
    ? { kind: "date", value: (m ? `${y}-${mm(m)}` : `${y}`) as PartialDate }
    : { kind: "unknown" };

export function parseCvDate(raw: string | null | undefined): ParsedCvDate {
  if (!raw) return { kind: "unknown" };
  const s = raw.normalize("NFKC").trim().toLocaleLowerCase("en").replace(/[.,]+$/, "").replace(/\s+/g, " ");
  if (!s) return { kind: "unknown" };
  if (PRESENT.has(s)) return { kind: "present" };

  let m: RegExpMatchArray | null;

  // 2021
  if ((m = s.match(/^(\d{4})$/))) return date(+m[1]);
  // 2021-03, 2021/03, 2021.03
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})$/)) && +m[2] >= 1 && +m[2] <= 12) return date(+m[1], +m[2]);
  // 03/2021, 3-2021, 03.2021
  if ((m = s.match(/^(\d{1,2})[-/.](\d{4})$/)) && +m[1] >= 1 && +m[1] <= 12) return date(+m[2], +m[1]);
  // 15/03/2021 or 03/15/2021: only use the month when it's unambiguous
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) {
    const [a, b, y] = [+m[1], +m[2], +m[3]];
    if (a > 12 && b >= 1 && b <= 12) return date(y, b);
    if (b > 12 && a >= 1 && a <= 12) return date(y, a);
    return date(y); // both could be the month: keep the year only
  }
  // Mar 2021, March 2021, Mar. 2021, Mart 2021
  if ((m = s.match(/^([\p{L}]+)\.? (\d{4})$/u))) {
    const month = MONTHS[m[1]];
    if (month) return date(+m[2], month);
    return date(+m[2]); // "Summer 2021" -> year only, no invented month
  }
  // 2021 Mar (rare, some TR/ISO-ish CVs)
  if ((m = s.match(/^(\d{4}) ([\p{L}]+)\.?$/u)) && MONTHS[m[2]]) return date(+m[1], MONTHS[m[2]]);

  return { kind: "unknown" };
}

/** PartialDate -> DB columns. Year precision is stored as Jan 1 with precision 'year'. */
export function partialDateToDb(d: PartialDate | null): { date: string | null; precision: "year" | "month" | null } {
  if (!d) return { date: null, precision: null };
  return d.length === 4
    ? { date: `${d}-01-01`, precision: "year" }
    : { date: `${d}-01`, precision: "month" };
}

/** DB columns -> PartialDate. */
export function dbToPartialDate(date: string | null, precision: string | null): PartialDate | null {
  if (!date) return null;
  return (precision === "year" ? date.slice(0, 4) : date.slice(0, 7)) as PartialDate;
}
