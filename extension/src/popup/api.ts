// The one call the extension makes: POST /api/extension/jobs with the user's token.

export const TOKEN_RE = /^hle_[A-Za-z0-9_-]{43}$/;

export type JobFields = { title: string; company: string; location: string; url: string; post_text: string };

export type SaveResult =
  | { kind: "created"; trackerUrl: string }
  | { kind: "duplicate"; trackerUrl: string }
  | { kind: "invalid_token"; message: string }
  | { kind: "rate_limited"; message: string }
  | { kind: "invalid"; message: string }
  | { kind: "error"; message: string };

const OFFLINE = "Couldn't reach Hirelight. Check your connection and try again.";

/** Only links back to the Hirelight server we called are opened. */
function sameOrigin(link: unknown, baseUrl: string): string | null {
  if (typeof link !== "string") return null;
  try {
    const u = new URL(link);
    return u.origin === new URL(baseUrl).origin ? u.toString() : null;
  } catch {
    return null;
  }
}

export async function saveJob(baseUrl: string, token: string, fields: JobFields, fetchFn: typeof fetch = fetch): Promise<SaveResult> {
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/api/extension/jobs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(fields),
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    return { kind: "error", message: OFFLINE };
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // keep {}
  }
  const message = typeof body.message === "string" ? body.message : "Something went wrong. Please try again.";

  if (res.status === 201 || res.status === 200) {
    const trackerUrl = sameOrigin(body.trackerUrl, baseUrl);
    if (trackerUrl && (body.status === "created" || body.status === "duplicate")) return { kind: body.status, trackerUrl };
    return { kind: "error", message: "Hirelight sent an answer we didn't expect." };
  }
  if (res.status === 401) return { kind: "invalid_token", message };
  if (res.status === 429) return { kind: "rate_limited", message };
  if (res.status === 400 || res.status === 413) return { kind: "invalid", message };
  if (res.status === 403) return { kind: "error", message: "Hirelight didn't accept requests from this extension. Is the server's EXTENSION_ORIGINS set?" };
  return { kind: "error", message };
}
