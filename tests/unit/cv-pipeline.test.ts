// "A sample CV parses correctly" and "nothing appears in the output that isn't in the source".
// Runs the real pipeline (text extraction -> response validation -> grounding -> draft) on
// the committed sample CV, with the model's reply supplied by a fixture (offline, no spend).
// tests/live/ runs the same checks against the real model.
import { describe, expect, it } from "vitest";
import { extractCvText, detectCvKind } from "@/lib/cv/extract-text";
import { interpretCvResponse } from "@/lib/ai/cv-prompt";
import { buildHaystack, isGrounded, verifyGrounding } from "@/lib/cv/grounding";
import { toProfileDraft } from "@/lib/cv/draft";
import { allStrings, expectedExtraction, fakeMessage, readFixture } from "./helpers";

describe.each(["sample-cv.pdf", "sample-cv.docx"])("sample CV (%s)", (file) => {
  async function run() {
    const bytes = await readFixture(file);
    const kind = detectCvKind(bytes);
    expect(kind).toBe(file.endsWith(".pdf") ? "pdf" : "docx");
    const text = await extractCvText(bytes, kind!);
    const extraction = interpretCvResponse(fakeMessage(await expectedExtraction()));
    return { text, extraction, grounded: verifyGrounding(extraction, text) };
  }

  it("parses into the expected profile draft", async () => {
    const { grounded } = await run();
    expect(grounded.dropped).toEqual([]);
    expect(grounded.failed).toBe(false);

    const draft = toProfileDraft(grounded.result);
    expect(draft.full_name).toBe("Leyla Demir");
    expect(draft.headline).toBe("Backend Engineer");
    expect(draft.email).toBe("leyla.demir@example.com");
    expect(draft.location).toBe("Izmir, Türkiye");
    expect(draft.languages).toEqual(["Turkish (native)", "English (C1)", "Arabic (B1)"]);
    expect(draft.skills).toEqual(["Go", "PostgreSQL", "Kafka", "Docker", "Kubernetes", "gRPC", "TypeScript"]);

    expect(draft.experiences.map((e) => [e.role, e.company, e.start, e.end, e.current])).toEqual([
      ["Senior Backend Engineer", "Kervan Logistics", "2022-03", null, true],
      ["Backend Developer", "Pazar Labs", "2019-06", "2022-02", false],
      ["Software Engineering Intern", "Ege University IT Office", "2018", "2018", false],
    ]);
    // Bullets are copied as written: the typo stays, the wrapped line is joined.
    expect(draft.experiences[0].bullets).toEqual([
      "Led the migration of the shipment-tracking monolith to Go microservices, cutting deploy time from 40 minutes to 6 minutes",
      "Reduced p95 latency from 820ms to 140ms by redesining the cache layer",
      "Mentored 3 junior engineers",
    ]);
    // Education is not experience.
    expect(draft.experiences.some((e) => /Computer Engineering/.test(e.role))).toBe(false);
  });

  it("has nothing in the output that isn't in the source text", async () => {
    const { text, grounded } = await run();
    const hay = buildHaystack(text);
    const strings = allStrings(grounded.result);
    expect(strings.length).toBeGreaterThan(20);
    for (const s of strings) expect(isGrounded(s, hay), `not in source: ${s}`).toBe(true);
  });

  it("catches and drops anything invented, reworded or 'improved'", async () => {
    const { text, extraction } = await run();
    const tampered = structuredClone(extraction);
    tampered.full_name = "LEYLA DEMIR"; // re-capitalised
    tampered.headline = "Senior Go Expert"; // invented
    tampered.experiences[0].bullets.push("Won the 2023 company innovation award"); // invented
    tampered.experiences[0].bullets[1] = "Reduced p95 latency from 820ms to 140ms by redesigning the cache layer"; // typo "fixed"
    tampered.experiences[1].bullets[0] = "Built the order API in Go and PostgreSQL"; // shortened
    tampered.experiences.push({ role: "Tech Lead", company: "Trendyol", start_date: "2017", end_date: "2018", bullets: ["Led a team of 12"] }); // invented job
    tampered.skills.push("React", "Java"); // not in the CV ("Java" must not match "JavaScript"-style substrings)
    tampered.languages.push("German (A2)");

    const g = verifyGrounding(tampered, text);
    const droppedValues = g.dropped.map((d) => d.value);
    expect(droppedValues).toEqual(
      expect.arrayContaining([
        "LEYLA DEMIR",
        "Senior Go Expert",
        "Won the 2023 company innovation award",
        "Reduced p95 latency from 820ms to 140ms by redesigning the cache layer",
        "Built the order API in Go and PostgreSQL",
        "Tech Lead",
        "Trendyol",
        "Led a team of 12",
        "React",
        "Java",
        "German (A2)",
      ]),
    );
    // ...and none of it survives into the result.
    const kept = allStrings(g.result);
    for (const v of droppedValues) expect(kept).not.toContain(v);
    expect(g.result.experiences.map((e) => e.company)).toEqual(["Kervan Logistics", "Pazar Labs", "Ege University IT Office"]);
    expect(g.failed).toBe(false); // most of the output is still genuine
  });
});
