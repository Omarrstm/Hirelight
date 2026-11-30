import { describe, expect, it } from "vitest";
import { buildEvidence, findUngrounded, fold, normalizeDigits, numbers, tokens } from "@/lib/truth/terms";

describe("truth/terms language mode", () => {
  it("reads Arabic-Indic and Persian digits as 0-9 (length-preserving)", () => {
    expect(normalizeDigits("١٢٣ و ۴۵ و ٣٫٥٪")).toBe("123 و 45 و 3.5%");
    expect(numbers("خبرة ١٠ سنوات", { lang: "ar" })).toEqual(["10"]);
    expect(numbers("خبرة ١٠ سنوات")).toEqual([]); // match mode is unchanged
  });

  it("folds Turkish dotted/dotless i and accents", () => {
    expect(fold("İzmir")).toBe(fold("Izmir"));
    expect(fold("Türkiye")).toBe("turkiye");
    expect(fold("Kırk")).toBe("kirk");
  });

  it("drops a Turkish suffix after an apostrophe, and English contractions", () => {
    expect(tokens("VYBE’yi Kervan Logistics'te 820ms'den I'm", { lang: "tr" }).map((t) => t.text)).toEqual([
      "VYBE",
      "Kervan",
      "Logistics",
      "820ms",
      "I",
    ]);
    // match mode only strips the English possessive
    expect(tokens("Kervan's VYBE’yi").map((t) => t.text)).toEqual(["Kervan", "VYBE’yi"]);
  });

  it("accepts a glued Turkish suffix on a known word, but not on an odd-shaped name", () => {
    const ev = buildEvidence(["ingilizce", "Rota Freight"], { lang: "tr" });
    expect(findUngrounded("Bunu İngilizcede yazdım.", ev, new Set(), { lang: "tr" }).terms).toEqual([]);
    expect(findUngrounded("Bunu RotaTrack ile yaptım.", ev, new Set(), { lang: "tr" }).terms).toEqual(["RotaTrack"]);
  });

  it("in Arabic every Latin word is checked, Arabic-script words are not", () => {
    const ev = buildEvidence(["Go PostgreSQL"], { lang: "ar" });
    expect(findUngrounded("بنيتُ خدمات باستخدام Go وPostgreSQL.", ev, new Set(), { lang: "ar" }).terms).toEqual([]);
    expect(findUngrounded("بنيتُ خدمات باستخدام redis.", ev, new Set(), { lang: "ar" }).terms).toEqual(["redis"]);
  });
});
