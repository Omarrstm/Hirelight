import { afterEach, describe, expect, it, vi } from "vitest";
import { AI_MOCK_PRODUCTION_ERROR, isAiMockEnabled } from "@/lib/ai/mock-guard";
import { extractProfileWithClaude, type ParseCvDeps } from "@/lib/ai/parse-cv";
import { expectedExtraction } from "./helpers";

afterEach(() => vi.unstubAllEnvs());

describe("isAiMockEnabled", () => {
  it("is on only for AI_MOCK=1 outside production", () => {
    expect(isAiMockEnabled({ AI_MOCK: "1", NODE_ENV: "development" })).toBe(true);
    expect(isAiMockEnabled({ AI_MOCK: "1", NODE_ENV: "test" })).toBe(true);
    expect(isAiMockEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(isAiMockEnabled({ AI_MOCK: "true", NODE_ENV: "development" })).toBe(false);
    expect(isAiMockEnabled({ AI_MOCK: "0", NODE_ENV: "development" })).toBe(false);
  });

  it("throws if switched on in production", () => {
    expect(() => isAiMockEnabled({ AI_MOCK: "1", NODE_ENV: "production" })).toThrow(AI_MOCK_PRODUCTION_ERROR);
  });

  it("is a no-op in production when not set", () => {
    expect(isAiMockEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(isAiMockEnabled({ NODE_ENV: "production", VERCEL_ENV: "production" })).toBe(false);
  });

  it("throws in any Vercel deployment, whatever NODE_ENV says", () => {
    for (const VERCEL_ENV of ["production", "preview"]) {
      expect(() => isAiMockEnabled({ AI_MOCK: "1", NODE_ENV: "development", VERCEL_ENV })).toThrow(AI_MOCK_PRODUCTION_ERROR);
    }
    // `vercel dev` on a laptop reports VERCEL_ENV=development: mock mode is allowed there
    expect(isAiMockEnabled({ AI_MOCK: "1", NODE_ENV: "development", VERCEL_ENV: "development" })).toBe(true);
  });
});

describe("extractProfileWithClaude in mock mode", () => {
  const spies = () => {
    const create = vi.fn();
    return {
      create,
      deps: {
        client: { messages: { create } } as unknown as ParseCvDeps["client"],
        reserve: vi.fn(async () => "res"),
        settle: vi.fn(async () => {}),
      },
    };
  };

  it("returns the sample profile with no Claude call and no reserve/settle", async () => {
    vi.stubEnv("AI_MOCK", "1");
    vi.stubEnv("ANTHROPIC_API_KEY", ""); // not needed
    const { create, deps } = spies();
    await expect(extractProfileWithClaude("user-1", "any text", deps)).resolves.toEqual(await expectedExtraction());
    expect(create).not.toHaveBeenCalled();
    expect(deps.reserve).not.toHaveBeenCalled();
    expect(deps.settle).not.toHaveBeenCalled();
  });

  it("refuses to run in production", async () => {
    vi.stubEnv("AI_MOCK", "1");
    vi.stubEnv("NODE_ENV", "production");
    const { create, deps } = spies();
    await expect(extractProfileWithClaude("user-1", "any text", deps)).rejects.toThrow(AI_MOCK_PRODUCTION_ERROR);
    expect(create).not.toHaveBeenCalled();
    expect(deps.reserve).not.toHaveBeenCalled();
  });

  it("is off by default (calls Claude as usual)", async () => {
    vi.stubEnv("AI_MOCK", "");
    const { create, deps } = spies();
    create.mockRejectedValueOnce(new Error("real call attempted"));
    await expect(extractProfileWithClaude("user-1", "any text", deps)).rejects.toThrow("real call attempted");
    expect(deps.reserve).toHaveBeenCalled();
  });
});
