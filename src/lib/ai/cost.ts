import type Anthropic from "@anthropic-ai/sdk";
import { MODEL_PRICING, type ModelId } from "./models";

// Cents for a Claude call, priced per model from models.ts. No network, no secrets.

export type TokenUsage = Pick<Anthropic.Usage, "input_tokens" | "output_tokens"> &
  Partial<Pick<Anthropic.Usage, "cache_creation_input_tokens" | "cache_read_input_tokens">>;

const roundUp = (cents: number) => Math.ceil(cents * 10_000) / 10_000; // DB is numeric(12,4)

function centsFor(model: ModelId, u: TokenUsage): number {
  const p = MODEL_PRICING[model];
  const usd =
    (u.input_tokens * p.inUsdPerMTok +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWriteUsdPerMTok +
      (u.cache_read_input_tokens ?? 0) * p.cacheReadUsdPerMTok +
      u.output_tokens * p.outUsdPerMTok) /
    1e6;
  return usd * 100;
}

/** Real cost from the response usage. */
export function costCents(model: ModelId, usage: TokenUsage): number {
  return roundUp(centsFor(model, usage));
}

/**
 * The most a call can cost, reserved before calling Claude. Input is counted
 * pessimistically (3 chars/token + `overheadTokens` for the schema and framing),
 * output at max_tokens.
 */
export function maxCostCents(model: ModelId, inputChars: number, maxOutputTokens: number, overheadTokens = 1500): number {
  const inputTokens = Math.ceil(inputChars / 3) + overheadTokens;
  return roundUp(centsFor(model, { input_tokens: inputTokens, output_tokens: maxOutputTokens }));
}
