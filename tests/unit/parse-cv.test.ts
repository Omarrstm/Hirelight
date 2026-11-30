import { describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { extractProfileWithClaude, type ParseCvDeps } from "@/lib/ai/parse-cv";
import { AiLimitError } from "@/lib/ai/usage";
import {
  CV_MAX_OUTPUT_TOKENS,
  CV_MODEL,
  CV_SYSTEM_PROMPT,
  CvParseError,
  actualCostCents,
  estimateMaxCostCents,
} from "@/lib/ai/cv-prompt";
import { expectedExtraction, fakeMessage } from "./helpers";

function deps(create: (...args: unknown[]) => Promise<unknown>) {
  const reserve = vi.fn(async () => "res-1");
  const settle = vi.fn(async () => {});
  const client = { messages: { create: vi.fn(create) } } as unknown as ParseCvDeps["client"];
  return { client, reserve, settle, create: (client.messages.create as unknown as ReturnType<typeof vi.fn>) };
}

const CV = "Leyla Demir\nBackend Engineer\n...";

describe("extractProfileWithClaude", () => {
  it("reserves first, sends the copy-only request, settles the real cost", async () => {
    const good = await expectedExtraction();
    const msg = fakeMessage(good);
    const d = deps(async () => msg);

    await expect(extractProfileWithClaude("user-1", CV, d)).resolves.toEqual(good);

    expect(d.reserve).toHaveBeenCalledWith("user-1", estimateMaxCostCents(CV));
    const req = d.create.mock.calls[0][0] as {
      model: string;
      system: string;
      output_config: { effort: string; format: { type: string } };
      messages: { content: string }[];
    };
    expect(req.model).toBe(CV_MODEL);
    expect(req.system).toBe(CV_SYSTEM_PROMPT);
    expect(req.output_config.effort).toBe("low");
    expect(req.output_config.format.type).toBe("json_schema");
    // One predictable model: no server-side fallback, no beta header.
    expect(req).not.toHaveProperty("fallbacks");
    expect(req).not.toHaveProperty("betas");
    expect(req.messages[0].content).toBe(`<cv>\n${CV}\n</cv>`);
    expect(d.settle).toHaveBeenCalledWith("user-1", "res-1", actualCostCents(msg.usage));
  });

  it("does not call Claude when the monthly cap is reached", async () => {
    const d = deps(async () => fakeMessage({}));
    d.reserve.mockRejectedValueOnce(new AiLimitError());
    await expect(extractProfileWithClaude("user-1", CV, d)).rejects.toBeInstanceOf(AiLimitError);
    expect(d.create).not.toHaveBeenCalled();
    expect(d.settle).not.toHaveBeenCalled();
  });

  it("still settles (at the real cost) when the output is malformed", async () => {
    const msg = fakeMessage({ name: "only this" });
    const d = deps(async () => msg);
    await expect(extractProfileWithClaude("user-1", CV, d)).rejects.toBeInstanceOf(CvParseError);
    expect(d.settle).toHaveBeenCalledWith("user-1", "res-1", actualCostCents(msg.usage));
  });

  it("settles at 0 when the API returns an error (not billed)", async () => {
    const d = deps(async () => {
      throw new Anthropic.InternalServerError(500, undefined, "boom", new Headers());
    });
    await expect(extractProfileWithClaude("user-1", CV, d)).rejects.toBeInstanceOf(Anthropic.APIError);
    expect(d.settle).toHaveBeenCalledWith("user-1", "res-1", 0);
  });

  it("settles at the full estimate on a timeout (the call may have run)", async () => {
    const d = deps(async () => {
      throw new Anthropic.APIConnectionTimeoutError();
    });
    await expect(extractProfileWithClaude("user-1", CV, d)).rejects.toBeInstanceOf(Anthropic.APIConnectionTimeoutError);
    expect(d.settle).toHaveBeenCalledWith("user-1", "res-1", estimateMaxCostCents(CV));
  });
});

describe("cost", () => {
  it("prices Opus 5.5 usage at $4 / $20 per million tokens", () => {
    // 1,000,000 input + 100,000 output = $4 + $2 = 600 cents
    expect(actualCostCents({ input_tokens: 1_000_000, output_tokens: 100_000 })).toBe(600);
  });
  it("the reservation is an upper bound for any reply that fits in max_tokens", () => {
    const cv = "x".repeat(40_000);
    const worst = { input_tokens: Math.ceil((CV_SYSTEM_PROMPT.length + cv.length) / 3), output_tokens: CV_MAX_OUTPUT_TOKENS };
    expect(actualCostCents(worst)).toBeLessThanOrEqual(estimateMaxCostCents(cv));
  });
  it("reserves well under the default 300-cent monthly cap", () => {
    // max 40k-char CV: ~15k input tokens * $4/M + 8000 output * $20/M ≈ 22 cents
    expect(estimateMaxCostCents("x".repeat(40_000))).toBeLessThan(25);
  });
});
