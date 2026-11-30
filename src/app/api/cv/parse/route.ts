import { createClient } from "@/lib/supabase/server";
import { AiLimitError } from "@/lib/ai/usage";
import { extractProfileWithClaude } from "@/lib/ai/parse-cv";
import { isAiMockEnabled } from "@/lib/ai/mock-guard";
import {
  CV_FILE_MESSAGES,
  CV_MIME,
  CvFileError,
  MAX_CV_BYTES,
  detectCvKind,
  extractCvText,
} from "@/lib/cv/extract-text";
import { verifyGrounding, type DroppedItem } from "@/lib/cv/grounding";
import { toProfileDraft } from "@/lib/cv/draft";
import type { ProfileDraft } from "@/lib/cv/schema";

// Node.js runtime (the default; `runtime` can't be set with cacheComponents). The model call
// can take a while on long CVs.
export const maxDuration = 300;

export type CvParseResponse =
  | { ok: true; cv_path: string; file_name: string; draft: ProfileDraft; dropped: DroppedItem[] }
  | { ok: false; code: string; message: string; cv_path?: string; file_name?: string };

const PARSE_FAILED =
  "We couldn't read this CV automatically. Try again, or fill in the form by hand.";

const fail = (status: number, code: string, message: string, extra: { cv_path?: string; file_name?: string } = {}) =>
  Response.json({ ok: false, code, message, ...extra } satisfies CvParseResponse, { status });

function nextMonthLabel() {
  const d = new Date();
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return first.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser(); // verified with Supabase; the id never comes from the request
  if (!user) return fail(401, "unauthorized", "Your session has expired. Please log in again.");

  // Cheap early reject before reading a huge body (multipart overhead allowance).
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_CV_BYTES + 64 * 1024) return fail(413, "too_large", CV_FILE_MESSAGES.too_large);

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return fail(400, "bad_request", CV_FILE_MESSAGES.unsupported_type);
  }
  if (!(file instanceof File) || file.size === 0) {
    return fail(400, "unsupported_type", CV_FILE_MESSAGES.unsupported_type);
  }
  if (file.size > MAX_CV_BYTES) return fail(413, "too_large", CV_FILE_MESSAGES.too_large);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectCvKind(bytes);
  if (!kind) return fail(400, "unsupported_type", CV_FILE_MESSAGES.unsupported_type);
  const fileName = file.name.slice(0, 200);

  // 1. Read the text first, so scans and broken files are never stored.
  let text: string;
  try {
    text = await extractCvText(bytes, kind);
  } catch (err) {
    if (err instanceof CvFileError) return fail(422, err.code, err.message);
    throw err;
  }

  // 2. Store the original in the private bucket, with the user's own client (storage RLS applies).
  const cvPath = `${user.id}/cv-${Date.now()}.${kind}`;
  const { error: uploadError } = await supabase.storage
    .from("cvs")
    .upload(cvPath, bytes, { contentType: CV_MIME[kind], upsert: false });
  if (uploadError) {
    console.error("cv upload failed", uploadError);
    return fail(500, "upload_failed", "We couldn't store your file. Please try again.");
  }

  // 3. Extract with Claude (inside the monthly cap), then keep only what's in the source.
  try {
    const extraction = await extractProfileWithClaude(user.id, text);
    const grounded = verifyGrounding(extraction, text);
    if (grounded.failed) {
      console.warn("cv grounding failed", { dropped: grounded.dropped.length, checked: grounded.checked });
      const message = isAiMockEnabled()
        ? `${PARSE_FAILED} (AI_MOCK is on: it only returns the sample profile, so upload tests/fixtures/cv/sample-cv.pdf or .docx.)`
        : PARSE_FAILED;
      return fail(502, "parse_failed", message, { cv_path: cvPath, file_name: fileName });
    }
    return Response.json({
      ok: true,
      cv_path: cvPath,
      file_name: fileName,
      draft: toProfileDraft(grounded.result),
      dropped: grounded.dropped,
    } satisfies CvParseResponse);
  } catch (err) {
    if (err instanceof AiLimitError) {
      return fail(
        429,
        "ai_limit",
        `You've used this month's AI allowance. Your CV is saved: fill in your profile by hand, or try again on ${nextMonthLabel()}.`,
        { cv_path: cvPath, file_name: fileName },
      );
    }
    console.error("cv parse failed", err);
    return fail(502, "parse_failed", PARSE_FAILED, { cv_path: cvPath, file_name: fileName });
  }
}
