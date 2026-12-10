import { describe, expect, it, vi } from "vitest";
import { saveJob, TOKEN_RE } from "../src/popup/api";

const BASE = "https://hirelight.test";
const TOKEN = `hle_${"A".repeat(43)}`;
const FIELDS = { title: "Dev", company: "Acme", location: "", url: "https://acme.com/jobs/1", post_text: "x" };

const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("saveJob", () => {
  it("POSTs the fields with the token as a Bearer header and no cookies", async () => {
    const f = reply(201, { status: "created", jobId: "j", trackerUrl: `${BASE}/dashboard/tracker?job=j` });
    await saveJob(BASE, TOKEN, FIELDS, f);
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/extension/jobs`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(init.credentials).toBe("omit");
    expect(JSON.parse(init.body as string)).toEqual(FIELDS);
  });

  it("created and duplicate carry the tracker link", async () => {
    expect(await saveJob(BASE, TOKEN, FIELDS, reply(201, { status: "created", trackerUrl: `${BASE}/dashboard/tracker?job=1` }))).toEqual({
      kind: "created",
      trackerUrl: `${BASE}/dashboard/tracker?job=1`,
    });
    expect(await saveJob(BASE, TOKEN, FIELDS, reply(200, { status: "duplicate", trackerUrl: `${BASE}/dashboard/tracker?job=2` }))).toEqual({
      kind: "duplicate",
      trackerUrl: `${BASE}/dashboard/tracker?job=2`,
    });
  });

  it("never opens a tracker link on another site", async () => {
    const res = await saveJob(BASE, TOKEN, FIELDS, reply(201, { status: "created", trackerUrl: "https://evil.example/phish" }));
    expect(res.kind).toBe("error");
  });

  it.each([
    [401, "invalid_token"],
    [429, "rate_limited"],
    [400, "invalid"],
    [413, "invalid"],
    [403, "error"],
    [500, "error"],
  ])("maps HTTP %i to %s with the server's message", async (status, kind) => {
    const res = await saveJob(BASE, TOKEN, FIELDS, reply(status, { error: "x", message: "Server says no." }));
    expect(res.kind).toBe(kind);
    if (status !== 403) expect(res).toHaveProperty("message", "Server says no.");
  });

  it("explains a network failure and a non-JSON answer", async () => {
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await saveJob(BASE, TOKEN, FIELDS, offline)).toEqual({ kind: "error", message: expect.stringMatching(/Couldn't reach Hirelight/) });
    expect((await saveJob(BASE, TOKEN, FIELDS, reply(502, "<html>Bad gateway</html>"))).kind).toBe("error");
  });
});

describe("TOKEN_RE", () => {
  it("matches the server's token shape only", () => {
    expect(TOKEN_RE.test(TOKEN)).toBe(true);
    expect(TOKEN_RE.test(`${TOKEN} `)).toBe(false);
    expect(TOKEN_RE.test("hle_short")).toBe(false);
  });
});
