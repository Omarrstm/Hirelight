import { describe, expect, it } from "vitest";
import { buildHaystack, isGrounded, verifyGrounding } from "@/lib/cv/grounding";
import type { CvExtraction } from "@/lib/cv/schema";

const g = (value: string, source: string) => isGrounded(value, buildHaystack(source));

describe("isGrounded", () => {
  it("ignores layout differences only", () => {
    expect(g("Built a REST API with Go", "•  Built a REST\n   API with Go")).toBe(true); // wrapped bullet
    expect(g("Kervan's “core” team – lead", "Kervan’s \"core\" team - lead")).toBe(true); // quotes/dashes
    expect(g("management", "manag-\nement")).toBe(true); // hyphenated line break
    expect(g("full-stack", "full-\nstack")).toBe(true);
  });

  it("is case-sensitive, so re-capitalising counts as a change", () => {
    expect(g("Leyla Demir", "LEYLA DEMIR")).toBe(false);
  });

  it("matches whole words only", () => {
    expect(g("Java", "Skills: JavaScript, TypeScript")).toBe(false);
    expect(g("Go", "Good communication")).toBe(false);
    expect(g("Go", "Skills: Go, Rust")).toBe(true);
    expect(g("C++", "Languages: C++, C#")).toBe(true);
  });

  it("rejects empty values", () => {
    expect(g("   ", "anything")).toBe(false);
  });
});

describe("verifyGrounding", () => {
  const source = "Ada Lovelace\nAnalyst\nEngineer — Acme\n2020 – 2021\n• Wrote things\nSkills: Go";
  const base: CvExtraction = {
    full_name: "Ada Lovelace", headline: "Analyst", email: null, location: null, languages: [],
    experiences: [{ role: "Engineer", company: "Acme", start_date: "2020", end_date: "2021", bullets: ["Wrote things"] }],
    skills: ["Go"],
  };

  it("keeps a fully grounded extraction untouched", () => {
    const r = verifyGrounding(base, source);
    expect(r.result).toEqual(base);
    expect(r.dropped).toEqual([]);
  });

  it("drops a role whose company isn't in the source, with its bullets", () => {
    const r = verifyGrounding({ ...base, experiences: [{ ...base.experiences[0], company: "Globex" }] }, source);
    expect(r.result.experiences).toEqual([]);
    expect(r.dropped.map((d) => d.value)).toEqual(["Globex", "Wrote things"]);
  });

  it("blanks a date that isn't in the source instead of keeping it", () => {
    const r = verifyGrounding({ ...base, experiences: [{ ...base.experiences[0], start_date: "Jan 2020" }] }, source);
    expect(r.result.experiences[0].start_date).toBeNull();
    expect(r.result.experiences[0].end_date).toBe("2021");
  });

  it("fails the whole parse when most of it is made up", () => {
    const r = verifyGrounding(
      { ...base, full_name: "Bob", headline: "CEO", skills: ["Rust", "Zig", "Elm"], languages: ["French"] },
      source,
    );
    expect(r.failed).toBe(true);
  });
});
