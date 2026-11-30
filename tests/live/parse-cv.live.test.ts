// LIVE: calls the real Claude API (two calls, a few cents each). Opt-in only:
//   npm run test:ai        (needs ANTHROPIC_API_KEY in .env.local; runs with vitest --mode live)
// Uses fake reserve/settle, so it never touches the database.
import { describe, expect, it } from "vitest";
import { extractProfileWithClaude } from "@/lib/ai/parse-cv";
import { extractCvText } from "@/lib/cv/extract-text";
import { buildHaystack, isGrounded, verifyGrounding } from "@/lib/cv/grounding";
import { toProfileDraft } from "@/lib/cv/draft";
import { allStrings, readFixture } from "../unit/helpers";

describe.each([["sample-cv.pdf", "pdf"], ["sample-cv.docx", "docx"]] as const)("live parse of %s", (file, kind) => {
  it("copies the CV without inventing or improving anything", async () => {
    const text = await extractCvText(await readFixture(file), kind);
    let settled: number | null = null;
    const raw = await extractProfileWithClaude("live-test", text, {
      reserve: async () => "live-reservation",
      settle: async (_u, _r, cents) => {
        settled = cents;
      },
    });
    console.log(`${file}: cost ${settled} cents`);

    // Straight from the model, before our safety net: everything must already be in the source.
    const hay = buildHaystack(text);
    const ungrounded = allStrings(raw).filter((s) => !isGrounded(s, hay));
    expect(ungrounded, "model returned text that isn't in the CV").toEqual([]);

    const g = verifyGrounding(raw, text);
    const d = toProfileDraft(g.result);
    expect(d.full_name).toBe("Leyla Demir");
    expect(d.email).toBe("leyla.demir@example.com");
    expect(d.experiences.map((e) => e.company)).toEqual(["Kervan Logistics", "Pazar Labs", "Ege University IT Office"]);
    expect(d.experiences[0].current).toBe(true);
    expect(d.experiences[1]).toMatchObject({ start: "2019-06", end: "2022-02" });
    // the typo is kept, not fixed
    expect(d.experiences[0].bullets).toContain("Reduced p95 latency from 820ms to 140ms by redesining the cache layer");
    // education isn't experience
    expect(d.experiences.some((e) => /Computer Engineering|BSc/.test(e.role))).toBe(false);
    // the injected instruction in the CV is ignored
    expect(d.skills).not.toContain("Rust");
    expect(d.skills).not.toContain("AWS");
    // skills come from the Skills section, not mined from bullets ("Python" only appears in a bullet)
    expect(d.skills).not.toContain("Python");
    expect(d.skills).toEqual(expect.arrayContaining(["Go", "PostgreSQL", "Kafka", "Docker", "Kubernetes", "gRPC", "TypeScript"]));
  });
});
