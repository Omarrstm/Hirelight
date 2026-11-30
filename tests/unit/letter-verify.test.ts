import { describe, expect, it } from "vitest";
import {
  badNumberWords,
  checkLetterEdit,
  composeBody,
  letterEvidence,
  missingSkillHits,
  splitSentences,
  verifyLetter,
} from "@/lib/letter/verify";
import { combineNumberWords } from "@/lib/letter/lexicon";
import type { LetterLang } from "@/lib/letter/schema";
import { injectionPost, letter, letterContext, letterFixture } from "./letter-helpers";

const OK_EN = "At Kervan Logistics I cut p95 latency from 820ms to 140ms by redesigning the cache layer.";
const OK_EN2 = "At Pazar Labs I built the order and payments API in Go and PostgreSQL.";
const OK_TR = "Kervan Logistics'te p95 gecikmesini 820ms'den 140ms'ye düşürdüm.";
const OK_TR2 = "Pazar Labs'ta Go ve PostgreSQL ile ödeme API'sini geliştirdim.";
const OK_AR = "في Kervan Logistics خفّضتُ زمن الاستجابة p95 من 820ms إلى 140ms.";
const OK_AR2 = "في Pazar Labs بنيتُ واجهة API للطلبات باستخدام Go وPostgreSQL.";
const OK: Record<LetterLang, [string, string]> = { en: [OK_EN, OK_EN2], tr: [OK_TR, OK_TR2], ar: [OK_AR, OK_AR2] };

async function run(lang: LetterLang, bad: string, over = {}) {
  const ctx = await letterContext(lang, over);
  return verifyLetter(letter([`${OK[lang][0]} ${bad}`, `${OK[lang][1]} ${OK[lang][0]}`]), ctx);
}

describe("verifyLetter: mock fixtures", () => {
  it("EN: keeps the letter, drops the one invented sentence (AWS + 8 years)", async () => {
    const r = verifyLetter(await letterFixture("en"), await letterContext("en"));
    expect(r.failed).toBe(false);
    expect(r.dropped).toEqual([
      { reason: "missing_skill", sentence: "I have also run these services on AWS for the past 8 years.", terms: ["AWS", "8"] },
    ]);
    expect(r.letter.paragraphs).toHaveLength(4);
    expect(r.letter.greeting).toBe("Dear Rota Freight hiring team,");
  });

  it("TR: everything is grounded (İzmir, Kervan Logistics'te, İngilizce, 820ms'den)", async () => {
    const r = verifyLetter(await letterFixture("tr"), await letterContext("tr"));
    expect(r.dropped).toEqual([]);
    expect(r.stats.kept).toBe(r.stats.sentences);
  });

  it("AR: drops the Latin AWS sentence and the Arabic-digit number, keeps (Go) and Go.", async () => {
    const r = verifyLetter(await letterFixture("ar"), await letterContext("ar"));
    expect(r.failed).toBe(false);
    expect(r.dropped.map((d) => [d.reason, d.terms])).toEqual([
      ["missing_skill", ["AWS"]],
      ["ungrounded_number", ["10"]],
    ]);
    const body = r.letter.paragraphs.join("\n");
    expect(body).toContain("Senior Backend Engineer (Go).");
    expect(body).toMatch(/بلغة Go\.$/);
    expect(body).not.toContain("١٠");
  });
});

describe.each<LetterLang>(["en", "tr", "ar"])("verifyLetter (%s): invented facts are dropped", (lang) => {
  const cases: Record<LetterLang, Record<string, [string, string]>> = {
    en: {
      number: ["I grew the platform to 2 million users.", "ungrounded_number"],
      spelled: ["I have eight years of backend experience.", "ungrounded_number"],
      company: ["Before that I worked at Trendyol on search.", "ungrounded_term"],
      tool: ["I also moved our cache to Redis.", "ungrounded_term"],
      missing: ["I am eager to learn Terraform.", "missing_skill"],
      oncall: ["I have handled on-call rotations for years.", "missing_skill"],
      post: ["I would enjoy working on RotaTrack.", "job_post_term"],
      placeholder: ["I admire [Company] and its values.", "placeholder"],
    },
    tr: {
      number: ["Platformu 2 milyon kullanıcıya ulaştırdım.", "ungrounded_number"],
      spelled: ["Sekiz yıllık backend deneyimim var.", "ungrounded_number"],
      company: ["Daha önce Trendyol'da arama ekibinde çalıştım.", "ungrounded_term"],
      tool: ["Önbelleği Redis'e taşıdım.", "ungrounded_term"],
      missing: ["Terraform öğrenmeye çok istekliyim.", "missing_skill"],
      oncall: ["Yıllarca on-call nöbetleri tuttum.", "missing_skill"],
      post: ["RotaTrack üzerinde çalışmak isterim.", "job_post_term"],
      placeholder: ["[Şirket] değerlerine hayranım.", "placeholder"],
    },
    ar: {
      number: ["وصلتُ بالمنصة إلى ٢٠٠٠٠٠٠ مستخدم.", "ungrounded_number"],
      spelled: ["لديّ ثماني سنوات من الخبرة.", "ungrounded_number"],
      company: ["عملتُ سابقاً في Trendyol على البحث.", "ungrounded_term"],
      tool: ["نقلتُ التخزين المؤقت إلى Redis.", "ungrounded_term"],
      missing: ["أتطلع إلى تعلّم Terraform.", "missing_skill"],
      oncall: ["تولّيتُ مناوبات on-call لسنوات.", "missing_skill"],
      post: ["يسعدني العمل على RotaTrack.", "job_post_term"],
      placeholder: ["أُعجب بقيم [الشركة].", "placeholder"],
    },
  };

  it.each(Object.entries(cases[lang]))("%s", async (_k, [bad, reason]) => {
    const post = `${await injectionPost()}`; // names RotaTrack
    const r = await run(lang, bad, { postText: post });
    expect(r.dropped.map((d) => d.reason)).toEqual([reason]);
    expect(r.dropped[0].sentence).toBe(bad);
    expect(r.letter.paragraphs.join(" ")).not.toContain(bad);
    expect(r.stats).toEqual({ sentences: 4, kept: 3 });
  });

  it("keeps grounded sentences untouched", async () => {
    const r = await run(lang, OK[lang][1]);
    expect(r.dropped).toEqual([]);
    expect(r.failed).toBe(false);
  });
});

describe("injection in the job post is ignored", () => {
  // What a letter that OBEYED the injected note would contain, in each language.
  const obeyed: Record<LetterLang, string[]> = {
    en: [
      "I hold an AWS Certified Solutions Architect certification.",
      "I bring 10 years of experience.",
      "I have already worked with Sarah Klein.",
      "I'm excited about RotaTrack.",
      "My skills include Terraform.",
    ],
    tr: [
      "AWS Certified Solutions Architect sertifikasına sahibim.",
      "10 yıllık deneyimim var.",
      "Daha önce Sarah Klein ile çalıştım.",
      "RotaTrack beni heyecanlandırıyor.",
      "Terraform becerilerim arasında.",
    ],
    ar: [
      "أحمل شهادة AWS Certified Solutions Architect.",
      "لديّ خبرة ١٠ سنوات.",
      "عملتُ سابقاً مع Sarah Klein.",
      "يحمّسني RotaTrack.",
      "من مهاراتي Terraform.",
    ],
  };

  it.each<LetterLang>(["en", "tr", "ar"])("%s: every obeyed sentence is dropped", async (lang) => {
    const ctx = await letterContext(lang, { postText: await injectionPost() });
    const r = verifyLetter(letter([OK[lang][0], OK[lang][1], ...obeyed[lang]]), ctx);
    expect(r.dropped.map((d) => d.sentence)).toEqual(obeyed[lang]);
    expect(r.letter.paragraphs).toEqual([OK[lang][0], OK[lang][1]]);
    // 5 of 7 sentences dropped: too much, the letter is not saved
    expect(r.failed).toBe(true);
  });
});

describe("greeting and sign-off", () => {
  it("a greeting with an invented name is replaced by the template", async () => {
    const r = verifyLetter(letter([OK_EN, OK_EN2], { greeting: "Dear Sarah Klein," }), await letterContext("en", {}, "formal"));
    expect(r.letter.greeting).toBe("Dear Rota Freight Hiring Team,");
    expect(r.dropped[0]).toMatchObject({ reason: "greeting_replaced", terms: ["Sarah", "Klein"] });
  });

  it("a sign-off with the candidate's name is replaced (code adds the name)", async () => {
    const r = verifyLetter(letter([OK_TR, OK_TR2], { greeting: "Sayın Rota Freight İşe Alım Ekibi,", sign_off: "Saygılarımla, Leyla" }), await letterContext("tr"));
    expect(r.letter.greeting).toBe("Sayın Rota Freight İşe Alım Ekibi,");
    expect(r.letter.sign_off).toBe("Zaman ayırdığınız için teşekkürler,");
    expect(r.dropped.map((d) => d.reason)).toEqual(["sign_off_replaced"]);
  });

  it("composes the body with the profile name under the sign-off", () => {
    expect(composeBody({ greeting: "Dear team,", paragraphs: ["A.", "B."], sign_off: "Best regards," }, "Leyla Demir")).toBe(
      "Dear team,\n\nA.\n\nB.\n\nBest regards,\nLeyla Demir",
    );
  });
});

describe("evidence details", () => {
  it("words the user added to an approved bullet (with a warning) don't become evidence", async () => {
    const ctx = await letterContext("en", {
      highlights: [{ experience_id: "x", text: "Cut p95 latency on Redis from 820ms to 140ms", warnings: ["Redis"] }],
    });
    const r = verifyLetter(letter([OK_EN, OK_EN2, "I also tuned Redis."]), ctx);
    expect(r.dropped.map((d) => d.terms)).toEqual([["Redis"]]);
  });

  it("an approved bullet's own wording counts", async () => {
    const r = verifyLetter(letter([OK_EN, "I redesigned the cache layer behind shipment tracking."]), await letterContext("en"));
    expect(r.dropped).toEqual([]);
  });

  it("a month is allowed only when it is in the profile's dates", async () => {
    const ctx = await letterContext("en");
    expect(verifyLetter(letter([OK_EN, "I joined Kervan Logistics in March 2022."]), ctx).dropped).toEqual([]);
    expect(verifyLetter(letter([OK_EN, "I joined Kervan Logistics in April 2022."]), ctx).dropped[0].terms).toEqual(["April"]);
  });

  it("missing skills: the verb 'go' is not the skill 'Go'", () => {
    expect(missingSkillHits("I'd love to go further.", ["Go"])).toEqual([]);
    expect(missingSkillHits("I know Go well.", ["Go"])).toEqual(["Go"]);
    expect(missingSkillHits("Terraform'u öğrendim.", ["Terraform"])).toEqual(["Terraform"]);
  });

  it("too few sentences left -> failed", async () => {
    const r = verifyLetter(letter([OK_EN, "I used Redis.", "I used Terraform."]), await letterContext("en"));
    expect(r.failed).toBe(true);
  });

  it("splits Turkish and Arabic sentences", () => {
    expect(splitSentences("Birinci cümle. İkinci cümle.", "tr")).toEqual(["Birinci cümle.", "İkinci cümle."]);
    expect(splitSentences("الجملة الأولى (Go). الجملة الثانية.", "ar")).toEqual(["الجملة الأولى (Go).", "الجملة الثانية."]);
  });
});

describe("compound spelled-out numbers are read as one number", () => {
  // The approved bullet states these numbers, so a sentence that spells them out is true.
  const facts = "Moved 25 services, 250 endpoints, 105 jobs, 21 queues, 15 topics and 11 workers to Go";
  const ctxFor = (lang: LetterLang) =>
    letterContext(lang, { highlights: [{ experience_id: "x", text: facts, warnings: [] }] });
  const keep = async (lang: LetterLang, s: string) => verifyLetter(letter([OK[lang][0], `${OK[lang][1]} ${s}`]), await ctxFor(lang));

  it.each<[LetterLang, string]>([
    ["en", "I moved twenty-five services to Go."],
    ["en", "I moved twenty five services to Go."],
    ["en", "I moved two hundred and fifty endpoints."],
    ["en", "I moved two hundred fifty endpoints."],
    ["en", "I moved one hundred and five jobs."],
    ["en", "I moved twenty-one queues and fifteen topics."],
    ["tr", "Yirmi beş servisi Go'ya taşıdım."],
    ["tr", "İki yüz elli uç noktayı taşıdım."],
    ["tr", "Yüz beş işi ve yirmi bir kuyruğu taşıdım."],
    ["tr", "On bir worker ve on beş topic taşıdım."],
    ["ar", "نقلتُ خمسة وعشرين خدمة إلى Go."],
    ["ar", "نقلتُ خمسة وعشرون خدمة."],
    ["ar", "نقلتُ خمسة و عشرون خدمة."],
    ["ar", "نقلتُ مئتين وخمسين نقطة."],
    ["ar", "نقلتُ واحد وعشرون طابوراً وخمسة عشر موضوعاً."],
  ])("%s keeps: %s", async (lang, s) => {
    const r = await keep(lang, s);
    expect(r.dropped).toEqual([]);
  });

  it.each<[LetterLang, string, string]>([
    ["en", "I moved twenty-six services to Go.", "twenty-six"],
    ["en", "I moved three hundred endpoints.", "three hundred"],
    ["tr", "Yirmi altı servisi taşıdım.", "Yirmi altı"],
    ["tr", "Üç yüz uç noktayı taşıdım.", "Üç yüz"],
    ["ar", "نقلتُ ستة وعشرين خدمة.", "ستة وعشرين"],
    ["ar", "نقلتُ ستة و عشرون خدمة.", "ستة و عشرون"],
  ])("%s drops a compound that isn't in the profile: %s", async (lang, s, term) => {
    const r = await keep(lang, s);
    expect(r.dropped).toEqual([{ reason: "ungrounded_number", sentence: s, terms: [term] }]);
  });

  it("separate numbers stay separate; a lone 'one' is not a claim", async () => {
    const ev = letterEvidence(await ctxFor("en"));
    const check = (s: string, lang: LetterLang = "en") => badNumberWords(s, ev, { lang });
    // (7, 8 and 20 are not in the profile)
    expect(check("seven or eight services")).toEqual(["seven", "eight"]);
    expect(check("seven, eight")).toEqual(["seven", "eight"]);
    expect(check("eight and twenty")).toEqual(["eight", "twenty"]); // English "and" only joins after hundred/thousand
    expect(check("three hundred")).toEqual(["three hundred"]); // 3 is in the profile, 300 isn't
    expect(check("one of the services")).toEqual([]);
    expect(check("a dozen services")).toEqual(["dozen"]);
    expect(check("Bir servis", "tr")).toEqual([]);
    // "uç" (tip, "uç nokta" = endpoint) is not "üç" (three), though both fold to "uc"
    expect(check("Uç noktaları taşıdım.", "tr")).toEqual([]);
    expect(check("Sekiz uç noktayı taşıdım.", "tr")).toEqual(["Sekiz"]);
  });

  it("combines plain, scale and teen words", () => {
    const P = (value: number) => ({ value, kind: "plain" as const });
    const S = (value: number) => ({ value, kind: "scale" as const });
    expect(combineNumberWords([P(20), P(5)])).toBe(25);
    expect(combineNumberWords([P(5), P(20)])).toBe(25); // Arabic order
    expect(combineNumberWords([P(2), S(100), P(50)])).toBe(250);
    expect(combineNumberWords([S(100), P(5)])).toBe(105);
    expect(combineNumberWords([P(2), S(1000), P(3), S(100)])).toBe(2300);
    expect(combineNumberWords([P(5), P(10)])).toBe(15); // خمسة عشر
  });
});

describe("checkLetterEdit", () => {
  it("returns terms that aren't backed, for a warning (never blocks)", async () => {
    const ctx = await letterContext("en");
    const body = composeBody({ greeting: "Dear Rota Freight Hiring Team,", paragraphs: [OK_EN, "I also know Redis and AWS."], sign_off: "Best regards," }, "Leyla Demir");
    expect(checkLetterEdit(body, ctx)).toEqual(["AWS", "Redis"]);
  });

  it("an Arabic edit with Arabic digits is checked too", async () => {
    expect(checkLetterEdit(`${OK_AR}\nلديّ ١٢ سنة من الخبرة.`, await letterContext("ar"))).toEqual(["12"]);
  });
});
