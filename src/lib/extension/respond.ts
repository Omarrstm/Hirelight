import { allowedOrigin, corsHeaders } from "./cors";

// Shared by the /api/extension/* routes.

export function json(origin: string | null, status: number, body: Record<string, unknown> | null): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (body) headers["Content-Type"] = "application/json";
  if (origin) Object.assign(headers, corsHeaders(origin));
  return new Response(body ? JSON.stringify(body) : null, { status, headers });
}

export const fail = (origin: string | null, status: number, error: string, message: string) => json(origin, status, { error, message });

export const INVALID_TOKEN = "Your extension token isn't valid. Connect the extension again.";

export const forbiddenOrigin = () => fail(null, 403, "forbidden_origin", "This address only accepts requests from the Hirelight extension.");

/** CORS preflight for the extension's origin only. */
export function preflight(request: Request): Response {
  const origin = allowedOrigin(request);
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}
