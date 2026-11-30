import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { reserveAiUsage, settleAiUsage } from "@/lib/ai/usage";
import { isAiMockEnabled } from "@/lib/ai/mock-guard";
import { mockCvExtraction } from "@/lib/ai/mock";
import { CvExtractionApi, type CvExtraction } from "@/lib/cv/schema";
import {
  CV_MAX_OUTPUT_TOKENS,
  CV_MODEL,
  CV_SYSTEM_PROMPT,
  actualCostCents,
  buildCvUserMessage,
  estimateMaxCostCents,
  interpretCvResponse,
} from "@/lib/ai/cv-prompt";

let cached: Anthropic | null = null;
const defaultClient = () =>
  (cached ??= new Anthropic({ timeout: 90_000, maxRetries: 2 })); // reads ANTHROPIC_API_KEY

export type ParseCvDeps = {
  client: Pick<Anthropic, "messages">;
  reserve: typeof reserveAiUsage;
  settle: typeof settleAiUsage;
};

/**
 * Extracts the CV's contents with Claude, inside the monthly-cap reservation.
 * `userId` must come from a verified session. Throws AiLimitError (cap reached) or
 * CvParseError (refusal / truncated / malformed output). The reservation is always
 * settled, including on failure.
 */
export async function extractProfileWithClaude(
  userId: string,
  cvText: string,
  deps: Partial<ParseCvDeps> = {},
): Promise<CvExtraction> {
  // Dev-only mock: no Claude call, no reserve/settle, no API key. Throws in production.
  if (isAiMockEnabled()) return mockCvExtraction();

  const { client = defaultClient(), reserve = reserveAiUsage, settle = settleAiUsage } = deps;

  const estimate = estimateMaxCostCents(cvText);
  const reservationId = await reserve(userId, estimate); // throws AiLimitError when over the cap

  let actual = 0;
  try {
    // One fixed model, no server-side fallback, so cost always matches the reserved rates.
    const message = await client.messages.create({
      model: CV_MODEL,
      max_tokens: CV_MAX_OUTPUT_TOKENS,
      system: CV_SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildCvUserMessage(cvText) }],
      output_config: {
        effort: "low", // copying, not reasoning; thinking can't be turned off on this model
        format: zodOutputFormat(CvExtractionApi),
      },
    });
    actual = actualCostCents(message.usage);
    return interpretCvResponse(message);
  } catch (err) {
    // A timed-out request may still have run (and been billed): count the full estimate.
    // Other API errors (4xx/5xx) aren't billed, so `actual` stays 0.
    if (err instanceof Anthropic.APIConnectionTimeoutError) actual = estimate;
    throw err;
  } finally {
    try {
      await settle(userId, reservationId, actual);
    } catch (settleErr) {
      // Leave the reservation open (counted at the estimate) rather than hide the real error.
      console.error("settle_ai_usage failed", settleErr);
    }
  }
}
