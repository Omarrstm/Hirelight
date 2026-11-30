import { readFile } from "node:fs/promises";
import type Anthropic from "@anthropic-ai/sdk";
import type { CvExtraction } from "@/lib/cv/schema";

const fixture = (name: string) => new URL(`../fixtures/cv/${name}`, import.meta.url);

export const readFixture = async (name: string) => new Uint8Array(await readFile(fixture(name)));

/** The extraction a correct model run must produce for sample-cv.{pdf,docx}. */
export const expectedExtraction = async (): Promise<CvExtraction> =>
  JSON.parse(await readFile(fixture("sample-cv.expected.json"), "utf8"));

/** A Messages API response carrying `payload` as its JSON text (shape of a real reply). */
export function fakeMessage(
  payload: unknown,
  overrides: Partial<Anthropic.Message> = {},
): Anthropic.Message {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    stop_sequence: null,
    content: [{ type: "text", text: typeof payload === "string" ? payload : JSON.stringify(payload), citations: null }],
    usage: {
      input_tokens: 1800,
      output_tokens: 700,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    },
    ...overrides,
  } as unknown as Anthropic.Message;
}

/** Every string a draft would show the user, except dates (those are parsed in code). */
export function allStrings(x: CvExtraction): string[] {
  return [
    x.full_name, x.headline, x.email, x.location,
    ...x.languages, ...x.skills,
    ...x.experiences.flatMap((e) => [e.role, e.company, e.start_date, e.end_date, ...e.bullets]),
  ].filter((s): s is string => typeof s === "string");
}
