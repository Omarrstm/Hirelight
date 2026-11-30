import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { readFixture, expectedExtraction } from "./helpers";

type Fn = (...args: unknown[]) => Promise<unknown>;

// ---- mocks: Supabase session + storage, and the Claude call ----
const state = vi.hoisted(() => ({
  user: { id: "11111111-1111-1111-1111-111111111111" } as { id: string } | null,
  upload: undefined as unknown as Mock<Fn>,
  extract: undefined as unknown as Mock<Fn>,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    storage: { from: () => ({ upload: state.upload }) },
  }),
}));
vi.mock("@/lib/ai/parse-cv", () => ({
  extractProfileWithClaude: (...args: unknown[]) => state.extract(...args),
}));

const { POST } = await import("@/app/api/cv/parse/route");
const { AiLimitError } = await import("@/lib/ai/usage");

async function post(file: string | null, name = file ?? "x.pdf") {
  const body = new FormData();
  if (file) body.append("file", new File([Buffer.from(await readFixture(file))], name));
  const res = await POST(new Request("http://localhost/api/cv/parse", { method: "POST", body }));
  return { status: res.status, json: await res.json() };
}

beforeEach(() => {
  state.user = { id: "11111111-1111-1111-1111-111111111111" };
  state.upload = vi.fn<Fn>(async () => ({ error: null }));
  state.extract = vi.fn<Fn>(async () => expectedExtraction());
});

describe("POST /api/cv/parse", () => {
  it("rejects a signed-out request", async () => {
    state.user = null;
    const r = await post("sample-cv.pdf");
    expect(r.status).toBe(401);
    expect(state.extract).not.toHaveBeenCalled();
  });

  it("returns a grounded draft and stores the file under the user's folder", async () => {
    const r = await post("sample-cv.pdf", "Leyla_CV.pdf");
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.json.cv_path).toMatch(/^11111111-1111-1111-1111-111111111111\/cv-\d+\.pdf$/);
    expect(r.json.file_name).toBe("Leyla_CV.pdf");
    expect(r.json.draft.experiences).toHaveLength(3);
    expect(r.json.dropped).toEqual([]);
    expect(state.upload).toHaveBeenCalledWith(r.json.cv_path, expect.any(Uint8Array), expect.objectContaining({ contentType: "application/pdf", upsert: false }));
    expect(state.extract).toHaveBeenCalledWith("11111111-1111-1111-1111-111111111111", expect.stringContaining("Leyla Demir"));
  });

  it("gives a clear error for a scanned PDF, without storing it or calling Claude", async () => {
    const r = await post("scanned-cv.pdf");
    expect(r.status).toBe(422);
    expect(r.json.code).toBe("scanned_pdf");
    expect(r.json.message).toMatch(/looks like a scan/);
    expect(state.upload).not.toHaveBeenCalled();
    expect(state.extract).not.toHaveBeenCalled();
  });

  it("rejects a file that isn't really a PDF/DOCX", async () => {
    const body = new FormData();
    body.append("file", new File([new Uint8Array([0x4d, 0x5a, 1, 2, 3])], "cv.pdf"));
    const res = await POST(new Request("http://localhost/api/cv/parse", { method: "POST", body }));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("unsupported_type");
  });

  it("returns a friendly cap message and keeps the stored file", async () => {
    state.extract = vi.fn<Fn>(async () => {
      throw new AiLimitError();
    });
    const r = await post("sample-cv.docx");
    expect(r.status).toBe(429);
    expect(r.json.code).toBe("ai_limit");
    expect(r.json.message).toMatch(/this month's AI allowance/);
    expect(r.json.cv_path).toMatch(/\.docx$/);
  });

  it("reports a failed parse when the output is mostly not in the CV", async () => {
    state.extract = vi.fn<Fn>(async () => ({
      full_name: "Someone Else", headline: "CEO", email: null, location: "Berlin", languages: ["German"],
      experiences: [{ role: "CTO", company: "Globex", start_date: null, end_date: null, bullets: ["Did it all"] }],
      skills: ["Rust"],
    }));
    const r = await post("sample-cv.pdf");
    expect(r.status).toBe(502);
    expect(r.json.code).toBe("parse_failed");
  });

  it("reports a failed parse when Claude errors", async () => {
    state.extract = vi.fn<Fn>(async () => {
      throw new Error("network");
    });
    const r = await post("sample-cv.pdf");
    expect(r.status).toBe(502);
    expect(r.json.message).toMatch(/fill in the form by hand/);
  });
});
