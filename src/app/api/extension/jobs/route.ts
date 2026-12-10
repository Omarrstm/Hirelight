import { firstIssue } from "@/lib/jobs/schema";
import { allowedOrigin, corsHeaders } from "@/lib/extension/cors";
import { ExtensionJob, MAX_BODY_BYTES } from "@/lib/extension/schema";
import { saveExtensionJob } from "@/lib/extension/save";
import { bearerToken, hashToken } from "@/lib/extension/token";

// "Save to Hirelight": the browser extension posts the job the user is looking at.
// No cookies or session: the extension sends a personal token (Authorization: Bearer hle_…),
// and extension_save_job saves the job for that token's owner only. No AI.

type Body = Record<string, unknown>;

function json(origin: string | null, status: number, body: Body): Response {
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (origin) Object.assign(headers, corsHeaders(origin));
  return new Response(JSON.stringify(body), { status, headers });
}

const fail = (origin: string | null, status: number, error: string, message: string) => json(origin, status, { error, message });

/** The body as text, or null if it is larger than `max` bytes (checked while reading). */
async function readCapped(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function OPTIONS(request: Request) {
  const origin = allowedOrigin(request);
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export async function POST(request: Request) {
  const origin = allowedOrigin(request);
  if (!origin) return fail(null, 403, "forbidden_origin", "This address only accepts requests from the Hirelight extension.");

  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return fail(origin, 401, "invalid_token", "Your extension token isn't valid. Create a new one in Hirelight settings.");

  const text = await readCapped(request, MAX_BODY_BYTES);
  if (text === null) return fail(origin, 413, "too_large", "This job post is too long to save.");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail(origin, 400, "bad_request", "The extension sent a request we couldn't read.");
  }
  const parsed = ExtensionJob.safeParse(raw);
  if (!parsed.success) return fail(origin, 400, "bad_request", firstIssue(parsed.error));

  let outcome;
  try {
    outcome = await saveExtensionJob(hashToken(token), parsed.data);
  } catch (e) {
    console.error("extension_save_job failed", e);
    return fail(origin, 500, "server_error", "We couldn't save this job right now. Please try again.");
  }

  const trackerUrl = (jobId: string) => new URL(`/dashboard/tracker?job=${jobId}`, request.url).toString();
  switch (outcome.status) {
    case "invalid_token":
      return fail(origin, 401, "invalid_token", "Your extension token isn't valid. Create a new one in Hirelight settings.");
    case "rate_limited":
      return fail(origin, 429, "rate_limited", "You've saved a lot of jobs in the last hour. Try again later.");
    case "duplicate":
      return json(origin, 200, { status: "duplicate", jobId: outcome.jobId, trackerUrl: trackerUrl(outcome.jobId) });
    case "created":
      return json(origin, 201, { status: "created", jobId: outcome.jobId, trackerUrl: trackerUrl(outcome.jobId) });
  }
}
