import type { LetterLang, LetterTone } from "./schema";

// Small word lists the letter checker needs because a translated word isn't spelled like
// its source. Everything here is compared folded (see truth/terms.ts `fold`).

// ---------- months ----------
// A month in the letter is only allowed when that month is in one of the profile's dates.
const MONTHS: { keys: string[]; en: string; tr: string }[] = [
  { keys: ["jan", "january", "ocak", "01"], en: "january", tr: "ocak" },
  { keys: ["feb", "february", "subat", "02"], en: "february", tr: "şubat" },
  { keys: ["mar", "march", "mart", "03"], en: "march", tr: "mart" },
  { keys: ["apr", "april", "nisan", "04"], en: "april", tr: "nisan" },
  { keys: ["may", "mayis", "05"], en: "may", tr: "mayıs" },
  { keys: ["jun", "june", "haziran", "06"], en: "june", tr: "haziran" },
  { keys: ["jul", "july", "temmuz", "07"], en: "july", tr: "temmuz" },
  { keys: ["aug", "august", "agustos", "08"], en: "august", tr: "ağustos" },
  { keys: ["sep", "sept", "september", "eylul", "09"], en: "september", tr: "eylül" },
  { keys: ["oct", "october", "ekim", "10"], en: "october", tr: "ekim" },
  { keys: ["nov", "november", "kasim", "11"], en: "november", tr: "kasım" },
  { keys: ["dec", "december", "aralik", "12"], en: "december", tr: "aralık" },
];

/** Month names (en + tr) for every month that appears in the given period strings. */
export function monthWords(periods: (string | null)[]): string[] {
  const out: string[] = [];
  for (const p of periods) {
    if (!p) continue;
    // "Mar 2022", "06/2019" (month before a 4-digit year)
    const words = p.toLocaleLowerCase("en").split(/[^\p{L}\d]+/u);
    const numeric = [...p.matchAll(/\b(\d{1,2})[./-](\d{4})\b/g)].map((m) => m[1].padStart(2, "0"));
    for (const m of MONTHS) {
      if (words.some((w) => m.keys.includes(w)) || numeric.some((n) => m.keys.includes(n))) out.push(m.en, m.tr);
    }
  }
  return out;
}

// ---------- language names ----------
// "Turkish (native)" in the profile lets "Türkçe" / "التركية" into a letter.
const LANGUAGES: string[][] = [
  ["english", "ingilizce", "الإنجليزية", "الانجليزية", "الإنكليزية"],
  ["turkish", "türkçe", "التركية"],
  ["arabic", "arapça", "العربية"],
  ["german", "almanca", "الألمانية"],
  ["french", "fransızca", "الفرنسية"],
  ["spanish", "ispanyolca", "الإسبانية"],
  ["italian", "italyanca", "الإيطالية"],
  ["russian", "rusça", "الروسية"],
  ["persian", "farsi", "farsça", "الفارسية"],
  ["kurdish", "kürtçe", "الكردية"],
  ["dutch", "hollandaca", "felemenkçe", "الهولندية"],
  ["portuguese", "portekizce", "البرتغالية"],
  ["chinese", "mandarin", "çince", "الصينية"],
  ["japanese", "japonca", "اليابانية"],
  ["korean", "korece", "الكورية"],
  ["hindi", "hintçe", "الهندية"],
  ["urdu", "urduca", "الأردية"],
  ["azerbaijani", "azerice", "azerbaycanca", "الأذربيجانية"],
];

/** Every spelling of every language the profile lists. `fold` is passed in to keep this file pure. */
export function languageWords(profileLanguages: string[], fold: (s: string) => string): string[] {
  const listed = new Set(profileLanguages.flatMap((l) => fold(l).split(/[^\p{L}]+/u)).filter(Boolean));
  return LANGUAGES.filter((group) => group.some((w) => listed.has(fold(w)))).flat();
}

// ---------- greeting / closing words ----------
// Not facts: allowed anywhere in a letter so "Dear Hiring Team" or "İşe Alım Ekibi" pass.
export const LETTER_WORDS = `dear hello hi hiring team manager managers recruiting recruitment recruiter talent acquisition
  committee whom concern sir madam regards sincerely best kind warm warmest yours thank thanks
  faithfully respectfully truly cheers wishes
  sayın değerli sevgili merhaba işe alım ekibi ekibine ekip yetkilisi yetkilileri insan kaynakları
  saygılarımla sevgilerimle teşekkürler teşekkür ederim iyi çalışmalar dileklerimle selamlar içten
  en zaman ayırdığınız için`
  .split(/\s+/)
  .filter(Boolean);

// ---------- spelled-out numbers ----------
// "eight years" is checked like "8 years", and neighbouring number words are read together:
// "twenty-five", "yirmi beş" and "خمسة وعشرون" are 25, "iki yüz elli" is 250.
//   plain      : added up            (twenty + five, خمسة + عشرون, on + bir)
//   scale      : multiplies before it (two hundred, iki yüz, ثلاث مئة; thousand/bin/ألف close a group)
//   one        : only counts inside a compound ("twenty-one", "on bir", "واحد وعشرون"); alone it's
//                too common ("one of", "bir", "واحد") to check
//   standalone : never joined ("dozen", "twice", "yüzlerce", "سنتين" = two years)
export type NumberWordKind = "plain" | "scale" | "one" | "standalone";
export type NumberWord = { value: number; kind: NumberWordKind };

type Table = Record<string, [number, NumberWordKind]>;
const P = (v: number): [number, NumberWordKind] => [v, "plain"];
const S = (v: number): [number, NumberWordKind] => [v, "scale"];
const ONE: [number, NumberWordKind] = [1, "one"];
const X = (v: number): [number, NumberWordKind] => [v, "standalone"];

const NUMBER_WORDS_EN: Table = {
  one: ONE, two: P(2), three: P(3), four: P(4), five: P(5), six: P(6), seven: P(7), eight: P(8), nine: P(9),
  ten: P(10), eleven: P(11), twelve: P(12), thirteen: P(13), fourteen: P(14), fifteen: P(15), sixteen: P(16),
  seventeen: P(17), eighteen: P(18), nineteen: P(19), twenty: P(20), thirty: P(30), forty: P(40),
  fifty: P(50), sixty: P(60), seventy: P(70), eighty: P(80), ninety: P(90),
  hundred: S(100), thousand: S(1000), million: S(1_000_000),
  hundreds: X(100), thousands: X(1000), millions: X(1_000_000), dozen: X(12), dozens: X(12),
  twice: X(2), double: X(2), doubled: X(2), triple: X(3), tripled: X(3),
};
const NUMBER_WORDS_TR: Table = {
  bir: ONE, iki: P(2), üç: P(3), dört: P(4), beş: P(5), altı: P(6), yedi: P(7), sekiz: P(8), dokuz: P(9),
  on: P(10), yirmi: P(20), otuz: P(30), kırk: P(40), elli: P(50), altmış: P(60), yetmiş: P(70),
  seksen: P(80), doksan: P(90),
  yüz: S(100), bin: S(1000), milyon: S(1_000_000),
  yüzlerce: X(100), binlerce: X(1000),
};
const NUMBER_WORDS_AR: Table = {
  واحد: ONE, واحدة: ONE, أحد: ONE, إحدى: ONE,
  اثنان: P(2), اثنين: P(2), اثنتان: P(2), اثنتين: P(2), اثنا: P(2), اثنتا: P(2),
  ثلاث: P(3), ثلاثة: P(3), أربع: P(4), أربعة: P(4), خمس: P(5), خمسة: P(5), ستة: P(6),
  سبع: P(7), سبعة: P(7), ثمان: P(8), ثماني: P(8), ثمانية: P(8), تسع: P(9), تسعة: P(9),
  عشر: P(10), عشرة: P(10),
  عشرين: P(20), عشرون: P(20), ثلاثين: P(30), ثلاثون: P(30), أربعين: P(40), أربعون: P(40),
  خمسين: P(50), خمسون: P(50), ستين: P(60), ستون: P(60), سبعين: P(70), سبعون: P(70),
  ثمانين: P(80), ثمانون: P(80), تسعين: P(90), تسعون: P(90),
  مئتان: P(200), مئتين: P(200), ألفان: P(2000), ألفين: P(2000),
  مئة: S(100), مائة: S(100), ألف: S(1000), مليون: S(1_000_000),
  مئات: X(100), آلاف: X(1000),
  سنتين: X(2), سنتان: X(2), عامين: X(2), عامان: X(2), شهرين: X(2),
};

// Turkish is matched on its exact lowercase spelling, NOT folded: "üç" (three) and "uç" (tip,
// as in "uç nokta" = endpoint) fold to the same word. Arabic is folded (hamza and vowel marks vary).
const keyOf = (word: string, lang: LetterLang, fold: (s: string) => string) =>
  lang === "tr" ? word.normalize("NFC").toLocaleLowerCase("tr") : fold(word);

const caches = new Map<LetterLang, Map<string, NumberWord>>();
function table(lang: LetterLang, fold: (s: string) => string): Map<string, NumberWord> {
  let t = caches.get(lang);
  if (!t) {
    const src = lang === "en" ? NUMBER_WORDS_EN : lang === "tr" ? NUMBER_WORDS_TR : NUMBER_WORDS_AR;
    t = new Map(Object.entries(src).map(([w, [value, kind]]) => [keyOf(w, lang, fold), { value, kind }]));
    caches.set(lang, t);
  }
  return t;
}

/**
 * A spelled-out number word in `lang` (`word` as written in the letter), or null.
 * Arabic words may carry a one-letter prefix (و ب ل ف ك) and/or the article (ال).
 */
export function numberWord(word: string, lang: LetterLang, fold: (s: string) => string): NumberWord | null {
  const t = table(lang, fold);
  const key = keyOf(word, lang, fold);
  if (lang !== "ar") return t.get(key) ?? null;
  for (const cand of [key, key.replace(/^[وبلفك]/u, ""), key.replace(/^[وبلفك]?ال/u, "")]) {
    const v = t.get(cand);
    if (v) return v;
  }
  return null;
}

/** The value of neighbouring number words: [20, 5] -> 25, [2, ×100, 50] -> 250, [×1000, 5] -> 1005. */
export function combineNumberWords(words: NumberWord[]): number {
  let total = 0;
  let current = 0;
  for (const w of words) {
    if (w.kind === "scale" && w.value < 1000) current = (current || 1) * w.value;
    else if (w.kind === "scale") {
      total += (current || 1) * w.value;
      current = 0;
    } else current += w.value;
  }
  return total + current;
}

// ---------- fallbacks ----------
// Used when Claude's greeting or sign-off doesn't pass the check.
export function templateGreeting(lang: LetterLang, tone: LetterTone, company: string | null): string {
  const c = company?.trim();
  if (lang === "tr") {
    if (tone === "formal") return c ? `Sayın ${c} İşe Alım Ekibi,` : "Sayın İşe Alım Ekibi,";
    return c ? `Merhaba ${c} ekibi,` : "Merhaba,";
  }
  if (lang === "ar") {
    if (tone === "formal") return c ? `فريق التوظيف في ${c} المحترم،` : "فريق التوظيف المحترم،";
    return c ? `مرحباً فريق ${c}،` : "مرحباً،";
  }
  if (tone === "formal") return c ? `Dear ${c} Hiring Team,` : "Dear Hiring Team,";
  if (tone === "warm") return c ? `Dear ${c} team,` : "Dear Hiring Team,";
  return c ? `Hello ${c} team,` : "Hello,";
}

export function templateSignOff(lang: LetterLang, tone: LetterTone): string {
  if (lang === "tr") return tone === "warm" ? "Zaman ayırdığınız için teşekkürler," : "Saygılarımla,";
  if (lang === "ar") return tone === "warm" ? "شكراً لوقتكم،" : "مع خالص التحية،";
  if (tone === "formal") return "Sincerely,";
  if (tone === "warm") return "Thank you for your time,";
  return "Best regards,";
}