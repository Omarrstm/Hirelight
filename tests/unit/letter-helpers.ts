import { readFile } from "node:fs/promises";
import type { LetterApi, LetterContext, LetterLang, LetterTone } from "@/lib/letter/schema";
import { EXP_IDS, sampleProfile, samplePost } from "./match-helpers";

const fixture = (p: string) => new URL(`../fixtures/${p}`, import.meta.url);

export const MISSING = ["AWS", "Terraform", "On-call experience"];
export const APPROVED = "Cut p95 latency from 820ms to 140ms by redesigning the cache layer behind shipment tracking";

/** The sample-CV profile applying to the sample job post (Rota Freight). */
export async function letterContext(lang: LetterLang, over: Partial<LetterContext> = {}, tone: LetterTone = "warm"): Promise<LetterContext> {
  const p = await sampleProfile();
  return {
    lang,
    tone,
    profile: {
      full_name: "Leyla Demir",
      headline: "Backend Engineer",
      email: "leyla.demir@example.com",
      location: "Izmir, Türkiye",
      languages: ["Turkish (native)", "English (C1)", "Arabic (B1)"],
      skills: p.skills,
      experiences: p.experiences,
    },
    highlights: [{ experience_id: EXP_IDS[0], text: APPROVED, warnings: [] }],
    job: { title: "Senior Backend Engineer (Go)", company: "Rota Freight" },
    postText: await samplePost(),
    missingSkills: MISSING,
    ...over,
  };
}

export const letterFixture = async (lang: LetterLang): Promise<LetterApi> =>
  JSON.parse(await readFile(fixture(`letter/letter-${lang}.json`), "utf8")) as LetterApi;

export const injectionPost = async () => readFile(fixture("letter/injection-post.txt"), "utf8");

/** A reply with the given paragraphs and a plain greeting/sign-off. */
export function letter(paragraphs: string[], extra: Partial<LetterApi> = {}): LetterApi {
  return { greeting: "Dear Rota Freight hiring team,", paragraphs, sign_off: "Best regards,", ...extra };
}
