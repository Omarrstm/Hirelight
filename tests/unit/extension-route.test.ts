import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

// POST /api/extension/jobs: origin, token, size and field checks happen before the database;
// the database answer (from extension_save_job) maps to the right status. The real function
// is covered against Supabase in tests/extension-tokens.test.mjs.

const state = vi.hoisted(() => ({
  calls: [] as { hash: string; job: Record<string, unknown> }[],
  outcome: { status: "created", jobId: "11111111-1111-4111-8111-111111111111" } as Record<string, unknown>,
  throws: false,
}));

vi.mock("@/lib/extension/save", () => ({
  saveExtensionJob: async (hash: string, job: Record<string, unknown>) => {
    state.calls.push({ hash, job });
    if (state.throws) throw new Error("db down");
    return state.outcome;
  },
}));

const EXT = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
process.env.EXTENSION_ORIGINS = `${EXT}, chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba`;

const { POST, OPTIONS } = await import("@/app/api/extension/jobs/route");

const TOKEN = `hle_${"A".repeat(43)}`;
const JOB_ID = "11111111-1111-4111-8111-111111111111";
const goodJob = {
  title: "  Frontend Engineer ",
  company: "Acme",
  location: "Istanbul, Türkiye",
  url: "https://www.linkedin.com/jobs/search/?currentJobId=4123456789&trk=x",
  post_text: "Build things.",
};

function req(body: unknown, { origin = EXT as string | null, auth = `Bearer ${TOKEN}` as string | null, raw = false } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  if (origin) headers.set("origin", origin);
  if (auth) headers.set("authorization", auth);
  return new Request("https://hirelight.test/api/extension/jobs", {
    method: "POST",
    headers,
    body: raw ? (body as string) : JSON.stringify(body),
  });
}

beforeEach(() => {
  state.calls = [];
  state.outcome = { status: "created", jobId: JOB_ID };
  state.throws = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("CORS", () => {
  it("answers the preflight for the extension's origin only", async () => {
    const ok = await OPTIONS(new Request("https://hirelight.test/api/extension/jobs", { method: "OPTIONS", headers: { origin: EXT } }));
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-origin")).toBe(EXT);
    expect(ok.headers.get("access-control-allow-headers")).toMatch(/Authorization/);

    const bad = await OPTIONS(new Request("https://hirelight.test/api/extension/jobs", { method: "OPTIONS", headers: { origin: "https://evil.example" } }));
    expect(bad.status).toBe(403);
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
  });

  it.each(["https://evil.example", "chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz", "null", null])(
    "refuses origin %j with 403 and no CORS headers, before reading the token",
    async (origin) => {
      const res = await POST(req(goodJob, { origin }));
      expect(res.status).toBe(403);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      expect(state.calls).toHaveLength(0);
    },
  );

  it("echoes only the calling origin on success", async () => {
    const res = await POST(req(goodJob));
    expect(res.headers.get("access-control-allow-origin")).toBe(EXT);
    expect(res.headers.get("vary")).toMatch(/Origin/);
  });
});

describe("token", () => {
  it.each([null, "", TOKEN, `Basic ${TOKEN}`, "Bearer hle_short", `Bearer ${TOKEN}x`, "Bearer eyJhbGciOiJIUzI1NiJ9.supabase-session"])(
    "401 for authorization %j without touching the database",
    async (auth) => {
      const res = await POST(req(goodJob, { auth }));
      expect(res.status).toBe(401);
      expect((await res.json()).error).toBe("invalid_token");
      expect(state.calls).toHaveLength(0);
    },
  );

  it("sends only the SHA-256 of the token to the database", async () => {
    await POST(req(goodJob));
    expect(state.calls[0].hash).toBe(createHash("sha256").update(TOKEN).digest("hex"));
    expect(JSON.stringify(state.calls[0])).not.toContain(TOKEN);
  });

  it("401 when the database doesn't know the token or it was revoked", async () => {
    state.outcome = { status: "invalid_token" };
    const res = await POST(req(goodJob));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid_token", message: expect.stringMatching(/token isn't valid/) });
  });
});

describe("body", () => {
  it("saves trimmed, normalized fields and returns 201 with a tracker link", async () => {
    const res = await POST(req(goodJob));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      status: "created",
      jobId: JOB_ID,
      trackerUrl: `https://hirelight.test/dashboard/tracker?job=${JOB_ID}`,
    });
    expect(state.calls[0].job).toEqual({
      title: "Frontend Engineer",
      company: "Acme",
      location: "Istanbul, Türkiye",
      url: "https://www.linkedin.com/jobs/view/4123456789/",
      post_text: "Build things.",
    });
  });

  it("turns empty optional fields into null", async () => {
    await POST(req({ title: "Dev", company: " ", location: "", url: "https://acme.com/jobs/1", post_text: null }));
    expect(state.calls[0].job).toEqual({ title: "Dev", company: null, location: null, url: "https://acme.com/jobs/1", post_text: null });
  });

  it.each([
    ["no title", { ...goodJob, title: "   " }],
    ["long title", { ...goodJob, title: "x".repeat(201) }],
    ["long company", { ...goodJob, company: "x".repeat(201) }],
    ["long location", { ...goodJob, location: "x".repeat(201) }],
    ["long description", { ...goodJob, post_text: "x".repeat(20_001) }],
    ["no url", { ...goodJob, url: undefined }],
    ["chrome:// url", { ...goodJob, url: "chrome://settings" }],
    ["javascript: url", { ...goodJob, url: "javascript:alert(1)" }],
    ["someone else's user id", { ...goodJob, user_id: "8b7f6a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b" }],
    ["a status", { ...goodJob, status: "offer" }],
    ["a match score", { ...goodJob, match_score: 99 }],
    ["an array", [goodJob]],
  ])("400 for %s, before the database", async (_label, body) => {
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("bad_request");
    expect(state.calls).toHaveLength(0);
  });

  it("400 for broken JSON", async () => {
    const res = await POST(req("{nope", { raw: true }));
    expect(res.status).toBe(400);
    expect(state.calls).toHaveLength(0);
  });

  it("413 for a body over the limit, before parsing", async () => {
    const res = await POST(req({ ...goodJob, post_text: "x".repeat(200_000) }));
    expect(res.status).toBe(413);
    expect(state.calls).toHaveLength(0);
  });

  it("accepts exactly 20,000 characters of description, including non-Latin text", async () => {
    const res = await POST(req({ ...goodJob, post_text: "ع".repeat(20_000) }));
    expect(res.status).toBe(201);
  });
});

describe("database outcomes", () => {
  it("200 duplicate with a link to the existing job", async () => {
    state.outcome = { status: "duplicate", jobId: JOB_ID };
    const res = await POST(req(goodJob));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "duplicate", jobId: JOB_ID, trackerUrl: `https://hirelight.test/dashboard/tracker?job=${JOB_ID}` });
  });

  it("429 when the hourly limit is reached", async () => {
    state.outcome = { status: "rate_limited" };
    const res = await POST(req(goodJob));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("rate_limited");
  });

  it("500 with a friendly message when the database fails", async () => {
    state.throws = true;
    const res = await POST(req(goodJob));
    expect(res.status).toBe(500);
    expect((await res.json()).message).toMatch(/couldn't save/);
    expect(res.headers.get("access-control-allow-origin")).toBe(EXT);
  });
});
