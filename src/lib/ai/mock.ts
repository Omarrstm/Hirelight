import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CvExtraction } from "@/lib/cv/schema";

// Dev-only stand-in for the Claude call (AI_MOCK=1, see mock-guard.ts). Returns what the
// model should extract from tests/fixtures/cv/sample-cv.{pdf,docx}. The file is read at
// request time rather than imported, so it is never bundled into a production build.
const FIXTURE = path.join(process.cwd(), "tests", "fixtures", "cv", "sample-cv.expected.json");

export async function mockCvExtraction(): Promise<CvExtraction> {
  await new Promise((r) => setTimeout(r, 400)); // let the "Reading your CV…" state show
  const json: unknown = JSON.parse(await readFile(FIXTURE, "utf8"));
  return CvExtraction.parse(json); // same validation as a real reply
}
