// No imports on purpose: next.config.ts loads this file too.

export const AI_MOCK_PRODUCTION_ERROR =
  "AI_MOCK=1 is set in a production or deployed environment. Mock AI is dev-only: remove AI_MOCK from the environment (.env.local, or the Vercel project settings) before building or deploying.";

/**
 * True when AI calls should be mocked (AI_MOCK=1). Throws in production (NODE_ENV) and in
 * any Vercel deployment (VERCEL_ENV production or preview), so mock mode can never be on in
 * a deployed build or server, whatever NODE_ENV says.
 */
export function isAiMockEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const on = env.AI_MOCK === "1";
  const deployed = env.NODE_ENV === "production" || env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview";
  if (on && deployed) throw new Error(AI_MOCK_PRODUCTION_ERROR);
  return on;
}
