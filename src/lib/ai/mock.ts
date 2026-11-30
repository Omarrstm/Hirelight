import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CvExtraction } from "@/lib/cv/schema";
import { MatchApiChecked, type MatchApi } from "@/lib/match/schema";
import { LetterApiChecked, type LetterApi, type LetterLang } from "@/lib/letter/schema";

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

// Cover letter: what Claude should write for the sample-CV profile and the sample job post,
// one per language (tone is ignored). EN has one invented sentence (AWS + "8 years"); AR has one
// with a Latin "AWS" and one with an Arabic-digit number, so the "removed" notice shows in dev.
const letterFixture = (lang: LetterLang) => path.join(process.cwd(), "tests", "fixtures", "letter", `letter-${lang}.json`);

export async function mockLetter(lang: LetterLang): Promise<LetterApi> {
  await new Promise((r) => setTimeout(r, 600)); // let the "Writing your letter…" state show
  const json: unknown = JSON.parse(await readFile(letterFixture(lang), "utf8"));
  return LetterApiChecked.parse(json); // same validation as a real reply; verifyLetter runs after
}
