import { beforeEach, describe, expect, it, vi } from "vitest";
import { RESET_PATH, resetRedirectUrl } from "@/lib/auth/reset";

const state = vi.hoisted(() => ({ exchangeError: null as null | { message: string }, codes: [] as string[] }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: async (code: string) => {
        state.codes.push(code);
        return { error: state.exchangeError };
      },
    },
  }),
}));

const { GET } = await import("@/app/auth/callback/route");
const go = async (qs: string) => (await GET(new Request(`https://hirelight-lilac.vercel.app/auth/callback?${qs}`))).headers.get("location");

beforeEach(() => {
  state.exchangeError = null;
  state.codes = [];
});

describe("resetRedirectUrl", () => {
  it("points the recovery email at the callback, then the reset page", () => {
    expect(resetRedirectUrl("https://hirelight-lilac.vercel.app")).toBe(
      "https://hirelight-lilac.vercel.app/auth/callback?next=%2Freset-password",
    );
    expect(resetRedirectUrl("http://localhost:3000/")).toBe("http://localhost:3000/auth/callback?next=%2Freset-password");
  });
});

describe("/auth/callback for password reset", () => {
  it("signs in with the recovery code and opens the reset page", async () => {
    expect(await go(`code=abc&next=${encodeURIComponent(RESET_PATH)}`)).toBe("https://hirelight-lilac.vercel.app/reset-password");
    expect(state.codes).toEqual(["abc"]);
  });

  it("sends a dead recovery link back to request a new one", async () => {
    state.exchangeError = { message: "invalid flow state" };
    expect(await go(`code=old&next=%2Freset-password`)).toBe("https://hirelight-lilac.vercel.app/forgot-password?error=link");
    expect(await go(`next=%2Freset-password`)).toBe("https://hirelight-lilac.vercel.app/forgot-password?error=link");
  });

  it("keeps the normal sign-in behaviour and refuses off-site redirects", async () => {
    expect(await go("code=abc")).toBe("https://hirelight-lilac.vercel.app/dashboard");
    expect(await go("code=abc&next=%2F%2Fevil.example")).toBe("https://hirelight-lilac.vercel.app/dashboard");
    state.exchangeError = { message: "bad" };
    expect(await go("code=abc")).toBe("https://hirelight-lilac.vercel.app/login?error=auth");
  });
});
