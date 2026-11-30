import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CvExtraction } from "@/lib/cv/schema";
import { MatchApiChecked, type MatchApi } from "@/lib/match/schema";

// Dev-only stand-in for the Claude call (AI_MOCK=1, see mock-guard.ts). Returns what the
// model should extract from tests/fixtures/cv/sample-cv.{pdf,docx}. The file is read at
// request time rather than imported, so it is never bundled into a production build.
const FIXTURE = path.join(process.cwd(), "tests", "fixtures", "cv", "sample-cv.expected.json");

export async function mockCvExtraction(): Promise<CvExtraction> {
  await new Promise((r) => setTimeout(r, 400)); // let the "Reading your CV…" state show
  const json: unknown = JSON.parse(await readFile(FIXTURE, "utf8"));
  return CvExtraction.parse(json); // same validation as a real reply
}

// Job match: the reply Claude should give for tests/fixtures/match/sample-job-post.txt against
// the sample-CV profile above (experience aliases E1…). It deliberately includes one bullet
// that adds "AWS", so the truth checker's "removed 1 suggestion" path shows in dev.
const MATCH_FIXTURE = path.join(process.cwd(), "tests", "fixtures", "match", "sample-match.json");

export async function mockMatch(): Promise<MatchApi> {
  await new Promise((r) => setTimeout(r, 600)); // let the "Reading the job post…" state show
  const json: unknown = JSON.parse(await readFile(MATCH_FIXTURE, "utf8"));
  return MatchApiChecked.parse(json); // same validation as a real reply; verifyMatch runs after
}
