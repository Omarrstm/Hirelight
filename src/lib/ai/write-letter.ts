import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { reserveAiUsage, settleAiUsage } from "@/lib/ai/usage";
import { isAiMockEnabled } from "@/lib/ai/mock-guard";
import { mockLetter } from "@/lib/ai/mock";
import { LetterApi, type LetterLang } from "@/lib/letter/schema";
import {
  LETTER_MAX_OUTPUT_TOKENS,
  LETTER_MODEL,
  LETTER_SYSTEM_PROMPT,
  estimateLetterCostCents,
  interpretLetterResponse,
  letterCostCents,
} from "@/lib/ai/letter-prompt";

let cached: Anthropic | null = null;
const defaultClient = () =>
  (cached ??= new Anthropic({ timeout: 120_000, maxRetries: 2 })); // reads ANTHROPIC_API_KEY

export type WriteLetterDeps = {
  client: Pick<Anthropic, "messages">;
  reserve: typeof reserveAiUsage;
  settle: typeof settleAiUsage;
};

/**
 * Asks Claude for a cover letter, inside the monthly-cap reservation. Returns the RAW reply:
 * the caller must run verifyLetter on it. `userId` must come from a verified session.
 * Throws AiLimitError or LetterParseError; the reservation is always settled.
 */
export async function writeLetterWithClaude(
  userId: string,
  userMessage: string,
  lang: LetterLang,
  deps: Partial<WriteLetterDeps> = {},
): Promise<LetterApi> {
  // Dev-only mock: no Claude call, no reserve/settle, no API key. Throws in production.
  if (isAiMockEnabled()) return mockLetter(lang);

  const { client = defaultClient(), reserve = reserveAiUsage, settle = settleAiUsage } = deps;

  const estimate = estimateLetterCostCents(userMessage);
  const reservationId = await reserve(userId, estimate); // throws AiLimitError when over the cap

  let actual = 0;
  try {
    // One fixed model (models.ts), no server-side fallback, so cost always matches the reserved rates.
    const message = await client.messages.create({
      model: LETTER_MODEL,
      max_tokens: LETTER_MAX_OUTPUT_TOKENS,
      system: LETTER_SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
      output_config: {
        effort: "medium",
        format: zodOutputFormat(LetterApi),
      },
    });
    actual = letterCostCents(message.usage);
    return interpretLetterResponse(message);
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
