import { describe, expect, it } from "vitest";
import { buildTailoredCv, orderSkills } from "@/lib/export/cv";
import { cvHtml, esc } from "@/lib/export/html";
import { APPROVED_1, approvals, cvProfile, KERVAN_1, KERVAN_2, KERVAN_3, STALE_APPROVED } from "./export-helpers";
import { EXP_IDS } from "./match-helpers";

describe("orderSkills", () => {
  it("puts matched skills first, then the rest in profile order", () => {
    expect(orderSkills(["AWS", "Go", "Kafka", "PostgreSQL"], ["postgresql", "Go"])).toEqual(["PostgreSQL", "Go", "AWS", "Kafka"]);
  });

  it("never adds a matched skill that isn't in the profile, and drops duplicates", () => {
    expect(orderSkills(["Go", "go ", "AWS"], ["Kubernetes", "Go", "GO"])).toEqual(["Go", "AWS"]);
  });
});

describe("buildTailoredCv", () => {
  it("uses approved text where it still fits the profile, the original everywhere else", async () => {
    const doc = buildTailoredCv(await cvProfile(), approvals(), []);
    const kervan = doc.experiences[0].bullets;
    expect(kervan).toEqual([
      { text: APPROVED_1, tailored: true },
      { text: KERVAN_2, tailored: false }, // stale approval -> current bullet
      { text: KERVAN_3, tailored: false },
    ]);
    expect(doc.stats).toEqual({ tailored: 1, stale: 1 });
    const all = JSON.stringify(doc);
    expect(all).not.toContain(STALE_APPROVED);
    expect(all).not.toContain(KERVAN_1);
  });

  it("is the plain profile with no approvals", async () => {
    const profile = await cvProfile();
    const doc = buildTailoredCv(profile, [], []);
    expect(doc.experiences.map((e) => e.bullets.map((b) => b.text))).toEqual(profile.experiences.map((e) => e.bullets));
    expect(doc.stats).toEqual({ tailored: 0, stale: 0 });
  });

  it("matches approvals by experience AND bullet position", async () => {
    const profile = await cvProfile();
    const wrongExp = [{ experience_id: EXP_IDS[1], bullet_index: 1, original: KERVAN_1, accepted_text: "ZZWRONG" }];
    const doc = buildTailoredCv(profile, wrongExp, []);
    expect(JSON.stringify(doc)).not.toContain("ZZWRONG");
    expect(doc.stats.stale).toBe(1);
  });

  it("tolerates whitespace/glyph differences in the original (same rule as the match page)", async () => {
    const doc = buildTailoredCv(
      await cvProfile(),
      [{ experience_id: EXP_IDS[0], bullet_index: 1, original: `  ${KERVAN_1.replace(/ /g, "  ")} `, accepted_text: APPROVED_1 }],
      [],
    );
    expect(doc.experiences[0].bullets[0]).toEqual({ text: APPROVED_1, tailored: true });
  });

  it("carries header, skills (matched first) and languages", async () => {
    const doc = buildTailoredCv(await cvProfile(), [], ["Kafka", "Rust"]);
    expect(doc.name).toBe("Leyla Demir");
    expect(doc.contact).toEqual(["leyla@example.com", "Istanbul"]);
    expect(doc.skills[0]).toBe("Kafka");
    expect(doc.skills).not.toContain("Rust");
    expect(doc.languages).toEqual(["Turkish", "English", "Arabic"]);
  });
});

describe("cvHtml", () => {
  it("escapes user text and loads nothing from the network", async () => {
    const profile = await cvProfile();
    profile.full_name = `<img src=x onerror=alert(1)>`;
    profile.experiences[0].bullets[2] = `<script>alert(1)</script> & "quotes"`;
    const html = cvHtml(buildTailoredCv(profile, [], []), "a4");
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img");
    expect(html).toContain(esc(`<script>alert(1)</script> & "quotes"`));
    expect(html).toMatch(/Content-Security-Policy" content="default-src 'none'/);
    expect(html).not.toMatch(/(src|href)=["']?https?:/i);
    // ATS-friendly layout: one column, no tables
    expect(html).not.toMatch(/<table|column-count|display:\s*grid|float:/i);
  });
});
// The end-to-end "no unapproved text in the PDF" check (DB rows -> route -> PDF) is in export-routes.test.ts.
