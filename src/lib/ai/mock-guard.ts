// No imports on purpose: next.config.ts loads this file too.

export const AI_MOCK_PRODUCTION_ERROR =
  "AI_MOCK=1 is set while NODE_ENV=production. Mock AI is dev-only: remove AI_MOCK from the environment (.env.local) before building or deploying.";

/**
 * True when AI calls should be mocked (AI_MOCK=1). Throws in production, so mock
 * mode can never be switched on in a production build or server.
 */
export function isAiMockEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const on = env.AI_MOCK === "1";
  if (on && env.NODE_ENV === "production") throw new Error(AI_MOCK_PRODUCTION_ERROR);
  return on;
}
