import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { reserveAiUsage, settleAiUsage } from "@/lib/ai/usage";
import { isAiMockEnabled } from "@/lib/ai/mock-guard";
import { mockMatch } from "@/lib/ai/mock";
import { MatchApi } from "@/lib/match/schema";
import {
  MATCH_MAX_OUTPUT_TOKENS,
  MATCH_MODEL,
  MATCH_SYSTEM_PROMPT,
  estimateMatchCostCents,
  interpretMatchResponse,
  matchCostCents,
} from "@/lib/ai/match-prompt";

let cached: Anthropic | null = null;
const defaultClient = () =>
  (cached ??= new Anthropic({ timeout: 120_000, maxRetries: 2 })); // reads ANTHROPIC_API_KEY

export type MatchJobDeps = {
  client: Pick<Anthropic, "messages">;
  reserve: typeof reserveAiUsage;
  settle: typeof settleAiUsage;
};

/**
 * Asks Claude for the match, inside the monthly-cap reservation. Returns the RAW reply
 * (aliases, unverified): the caller must run verifyMatch on it. `userId` must come from a
 * verified session. Throws AiLimitError or MatchParseError; the reservation is always settled.
 */
export async function analyseMatchWithClaude(
  userId: string,
  userMessage: string,
  deps: Partial<MatchJobDeps> = {},
): Promise<MatchApi> {
  // Dev-only mock: no Claude call, no reserve/settle, no API key. Throws in production.
  if (isAiMockEnabled()) return mockMatch();

  const { client = defaultClient(), reserve = reserveAiUsage, settle = settleAiUsage } = deps;

  const estimate = estimateMatchCostCents(userMessage);
  const reservationId = await reserve(userId, estimate); // throws AiLimitError when over the cap

  let actual = 0;
  try {
    // One fixed model (models.ts), no server-side fallback, so cost always matches the reserved rates.
    const message = await client.messages.create({
      model: MATCH_MODEL,
      max_tokens: MATCH_MAX_OUTPUT_TOKENS,
      system: MATCH_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
      output_config: {
        effort: "medium", // rewriting + judging fit; thinking can't be disabled on this model
        format: zodOutputFormat(MatchApi),
      },
    });
    actual = matchCostCents(message.usage);
    return interpretMatchResponse(message);
  } catch (err) {
    // A timed-out request may still have run (and been billed): count the full estimate.
    if (err instanceof Anthropic.APIConnectionTimeoutError) actual = estimate;
    throw err;
  } finally {
    try {
      await settle(userId, reservationId, actual);
    } catch (settleErr) {
      console.error("settle_ai_usage failed", settleErr);
    }
  }
}
