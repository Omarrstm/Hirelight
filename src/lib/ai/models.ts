// Which Claude model each feature uses, and what it costs. The ONLY place model names live.
// Cost estimates (the monthly-cap reservation) and settled costs both read MODEL_PRICING,
// so switching a feature's model here keeps its reservation in sync. A model with no
// pricing entry is a type error.

export const MODEL_PRICING = {
  "claude-opus-5-5": { inUsdPerMTok: 4, outUsdPerMTok: 20, cacheWriteUsdPerMTok: 5, cacheReadUsdPerMTok: 0.4 },
  "claude-sonnet-5-5": { inUsdPerMTok: 2, outUsdPerMTok: 10, cacheWriteUsdPerMTok: 2.5, cacheReadUsdPerMTok: 0.1 },
} as const satisfies Record<
  string,
  { inUsdPerMTok: number; outUsdPerMTok: number; cacheWriteUsdPerMTok: number; cacheReadUsdPerMTok: number }
>;

export type ModelId = keyof typeof MODEL_PRICING;

/** CV extraction (Task 2). */
export const CV_MODEL: ModelId = "claude-opus-5-5";

/** Job match + tailored bullets (Task 3). Switch the match model here. */
export const MATCH_MODEL: ModelId = "claude-sonnet-5-5";

/** Cover letters (Task 4). Switch the letter model here. */
export const LETTER_MODEL: ModelId = "claude-sonnet-5-5";
