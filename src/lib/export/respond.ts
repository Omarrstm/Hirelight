import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ExportErrorCode = "bad_request" | "unauthenticated" | "not_found" | "no_profile" | "rate_limited" | "render_failed";

const STATUS: Record<ExportErrorCode, number> = {
  bad_request: 400,
  unauthenticated: 401,
  not_found: 404,
  no_profile: 409,
  rate_limited: 429,
  render_failed: 500,
};

export function exportError(code: ExportErrorCode, message: string): Response {
  return Response.json({ ok: false, code, message }, { status: STATUS[code], headers: { "Cache-Control": "private, no-store" } });
}

/** `attachment` with an ASCII fallback plus the exact UTF-8 name (RFC 6266 / 5987). */
export function contentDisposition(filename: string): string {
  const clean = filename.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim() || "document.pdf";
  const ascii = clean.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim() || "document.pdf";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}

export function pdfResponse(bytes: Uint8Array, filename: string): Response {
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition(filename),
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Claims one export from the caller's hourly allowance (migration 0006, claim_export).
 * Runs as the signed-in user: the function only ever counts auth.uid()'s own exports.
 */
export async function claimExport(supabase: Supabase, kind: "cv" | "letter"): Promise<boolean> {
  const { data, error } = await supabase.rpc("claim_export", { p_kind: kind });
  if (error) throw error;
  return data === true;
}

export const RATE_LIMIT_MESSAGE = "You've exported a lot in the last hour. Try again in a little while.";
