import { describe, expect, it } from "vitest";
import { CvExtraction, ProfileInput } from "@/lib/cv/schema";
import { CvParseError, interpretCvResponse } from "@/lib/ai/cv-prompt";
import { expectedExtraction, fakeMessage } from "./helpers";

describe("CvExtraction rejects malformed output", async () => {
  const good = await expectedExtraction();

  it("accepts the expected sample", () => {
    expect(CvExtraction.safeParse(good).success).toBe(true);
  });

  const bad: [string, unknown][] = [
    ["missing key", Object.fromEntries(Object.entries(good).filter(([k]) => k !== "skills"))],
    ["extra key", { ...good, summary: "Great engineer" }],
    ["extra key inside an experience", { ...good, experiences: [{ ...good.experiences[0], seniority: "senior" }] }],
    ["string instead of array", { ...good, skills: "Go, Kafka" }],
    ["number instead of string", { ...good, full_name: 42 }],
    ["empty role", { ...good, experiences: [{ ...good.experiences[0], role: "  " }] }],
    ["not an email", { ...good, email: "leyla at example" }],
    ["bullets not strings", { ...good, experiences: [{ ...good.experiences[0], bullets: [1, 2] }] }],
    ["null instead of array", { ...good, languages: null }],
    ["not an object", ["Leyla"]],
  ];
  it.each(bad)("rejects: %s", (_name, value) => {
    expect(CvExtraction.safeParse(value).success).toBe(false);
  });
});

describe("interpretCvResponse", async () => {
  const good = await expectedExtraction();
  const reason = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e instanceof CvParseError ? e.reason : "other";
    }
    return "none";
  };

  it("returns the validated extraction", () => {
    expect(interpretCvResponse(fakeMessage(good))).toEqual(good);
  });
  it("rejects a refusal", () => {
    expect(reason(() => interpretCvResponse(fakeMessage(good, { stop_reason: "refusal" })))).toBe("refusal");
  });
  it("rejects a truncated reply", () => {
    expect(reason(() => interpretCvResponse(fakeMessage('{"full_name": "Ley', { stop_reason: "max_tokens" })))).toBe("truncated");
  });
  it("rejects invalid JSON", () => {
    expect(reason(() => interpretCvResponse(fakeMessage("Sure! Here is the JSON: {...}")))).toBe("invalid_json");
  });
  it("rejects valid JSON with the wrong shape", () => {
    expect(reason(() => interpretCvResponse(fakeMessage({ name: "Leyla" })))).toBe("invalid_shape");
  });
  it("rejects an empty reply", () => {
    expect(reason(() => interpretCvResponse({ stop_reason: "end_turn", content: [] }))).toBe("empty");
  });
});

describe("ProfileInput (save action)", () => {
  const base = {
    full_name: "Leyla", headline: "", email: "", location: null, languages: [], skills: ["Go"], cv_path: null,
    experiences: [{ role: "Dev", company: "Acme", start: "2021-03", end: "2021", bullets: ["x"] }],
  };
  it("accepts year-only end in the same year as a month start", () => {
    const r = ProfileInput.safeParse(base);
    expect(r.success).toBe(true);
    expect(r.data?.headline).toBeNull(); // "" -> null
    expect(r.data?.email).toBeNull();
  });
  it("rejects an end before the start", () => {
    expect(ProfileInput.safeParse({ ...base, experiences: [{ ...base.experiences[0], start: "2022", end: "2021-12" }] }).success).toBe(false);
  });
  it("rejects a made-up date shape", () => {
    expect(ProfileInput.safeParse({ ...base, experiences: [{ ...base.experiences[0], start: "2021-03-15" }] }).success).toBe(false);
  });
  it("rejects duplicate skills", () => {
    expect(ProfileInput.safeParse({ ...base, skills: ["Go", "go"] }).success).toBe(false);
  });
});
