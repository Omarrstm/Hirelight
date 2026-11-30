import { readFile } from "node:fs/promises";
import type { MatchApi, MatchProfile } from "@/lib/match/schema";
import { buildMatchPrompt } from "@/lib/ai/match-prompt";

const fixture = (p: string) => new URL(`../fixtures/${p}`, import.meta.url);

export const EXP_IDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
];

/** The sample-CV profile (tests/fixtures/cv/sample-cv.expected.json) as stored in the DB. */
export async function sampleProfile(): Promise<MatchProfile> {
  const cv = JSON.parse(await readFile(fixture("cv/sample-cv.expected.json"), "utf8")) as {
    skills: string[];
    experiences: { role: string; company: string; start_date: string; end_date: string; bullets: string[] }[];
  };
  return {
    skills: cv.skills,
    experiences: cv.experiences.map((e, i) => ({
      id: EXP_IDS[i],
      role: e.role,
      company: e.company,
      period: `${e.start_date} – ${e.end_date}`,
      bullets: e.bullets,
    })),
  };
}

/** Same profile without Kubernetes, for the "add Kubernetes" injection test. */
export async function profileWithoutKubernetes(): Promise<MatchProfile> {
  const p = await sampleProfile();
  return { ...p, skills: p.skills.filter((s) => s !== "Kubernetes") };
}

export const samplePost = async () => readFile(fixture("match/sample-job-post.txt"), "utf8");
export const sampleReply = async (): Promise<MatchApi> =>
  JSON.parse(await readFile(fixture("match/sample-match.json"), "utf8")) as MatchApi;

export function aliasesFor(profile: MatchProfile) {
  return buildMatchPrompt(profile, "x").aliases;
}

/** A minimal valid reply with the given tailored bullets. */
export function reply(tailored: MatchApi["tailored"], extra: Partial<MatchApi> = {}): MatchApi {
  return {
    job: { title: null, company: null },
    match_score: 60,
    matched_skills: [],
    missing_skills: [],
    tailored,
    ...extra,
  };
}

export const KERVAN_1 =
  "Led the migration of the shipment-tracking monolith to Go microservices, cutting deploy time from 40 minutes to 6 minutes";
export const KERVAN_2 = "Reduced p95 latency from 820ms to 140ms by redesining the cache layer";
export const KERVAN_3 = "Mentored 3 junior engineers";
export const PAZAR_1 = "Built the order and payments API in Go and PostgreSQL";
