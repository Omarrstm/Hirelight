import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LetterApi } from "@/lib/letter/schema";

// ---- a programmable fake of the Supabase client ----
type Reply = { data: unknown; error: unknown };
type Handler = (table: string, ops: unknown[][]) => Reply;

const state = vi.hoisted(() => ({
  user: { id: "8b7f6a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b" } as { id: string } | null,
  log: [] as { table: string; ops: unknown[][] }[],
  handle: (() => ({ data: null, error: null })) as Handler,
  claude: null as null | (() => Promise<unknown>),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => {
      const entry = { table, ops: [] as unknown[][] };
      state.log.push(entry);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "insert", "update", "upsert", "delete", "eq", "order", "not"]) {
        b[m] = (...args: unknown[]) => {
          entry.ops.push([m, ...args]);
          return b;
        };
      }
      const finish = (m: string) => async () => {
        entry.ops.push([m]);
        return state.handle(table, entry.ops);
      };
      b.single = finish("single");
      b.maybeSingle = finish("maybeSingle");
      b.then = (resolve: (r: Reply) => void) => resolve(state.handle(table, entry.ops));
      return b;
    },
  }),
}));

vi.mock("@/lib/ai/write-letter", () => ({
  writeLetterWithClaude: vi.fn(async () => state.claude!()),
}));

const { generateLetter, editLetter } = await import("@/app/dashboard/letter/actions");
const { writeLetterWithClaude } = await import("@/lib/ai/write-letter");
const { sampleProfile, samplePost, EXP_IDS } = await import("./match-helpers");
const { APPROVED, letterFixture } = await import("./letter-helpers");

const JOB = "44444444-4444-4444-8444-444444444444";
const LETTER = "77777777-7777-4777-8777-777777777777";

const opsOf = (table: string) => state.log.filter((e) => e.table === table).flatMap((e) => e.ops);
const find = (table: string, m: string) => opsOf(table).find((o) => o[0] === m);

let existing: Record<string, unknown> | null;

beforeEach(async () => {
  state.user = { id: "8b7f6a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b" };
  state.log = [];
  vi.mocked(writeLetterWithClaude).mockClear();
  const p = await sampleProfile();
  const post = await samplePost();
  existing = null;
  state.handle = (table, ops) => {
    if (table === "profiles")
      return {
        data: { id: "prof-1", full_name: "Leyla Demir", headline: "Backend Engineer", email: "l@example.com", location: "Izmir, Türkiye", languages: ["Turkish (native)", "English (C1)"] },
        error: null,
      };
    if (table === "experiences")
      return {
        data: p.experiences.map((e, i) => ({
          id: e.id, role: e.role, company: e.company, bullets: e.bullets,
          start_date: i === 0 ? "2022-03-01" : null, start_precision: i === 0 ? "month" : null, end_date: null, end_precision: null,
        })),
        error: null,
      };
    if (table === "skills") return { data: p.skills.map((name) => ({ name })), error: null };
    if (table === "jobs")
      return {
        data: { id: JOB, title: "Senior Backend Engineer (Go)", company: "Rota Freight", post_text: post,
          analysis: { matched_skills: ["Go"], missing_skills: ["AWS", "Terraform"] } },
        error: null,
      };
    if (table === "tailored_bullets") return { data: [{ experience_id: EXP_IDS[0], accepted_text: APPROVED, warnings: [] }], error: null };
    if (table === "cover_letters") {
      const up = ops.find((o) => o[0] === "upsert" || o[0] === "update");
      if (up) {
        const row = { id: LETTER, job_id: JOB, language: "en", tone: "warm", updated_at: "2026-11-30T00:00:00Z", ...existing, ...(up[1] as object) };
        return { data: row, error: null };
      }
      return { data: existing, error: null };
    }
    return { data: null, error: null };
  };
});

describe("generateLetter", () => {
  it("writes, checks and UPSERTS the letter for (job, language, tone)", async () => {
    state.claude = async () => letterFixture("en");
    const res = await generateLetter({ jobId: JOB, language: "en", tone: "warm" });
    expect(res.ok).toBe(true);

    const [, row, opts] = find("cover_letters", "upsert")!;
    expect(opts).toEqual({ onConflict: "job_id,language,tone" });
    const r = row as Record<string, unknown>;
    expect(r).toMatchObject({ job_id: JOB, language: "en", tone: "warm", edited: false, warnings: [], model: "claude-sonnet-5-5" });
    expect(r.body).toMatch(/^Dear Rota Freight hiring team,\n\n/);
    expect(r.body).toMatch(/Thank you for your time,\nLeyla Demir$/);
    expect(r.body).not.toMatch(/AWS|8 years/);
    expect(r.dropped).toEqual([expect.objectContaining({ reason: "missing_skill", terms: ["AWS", "8"] })]);
    expect(res.ok && res.letter.dropped).toHaveLength(1);
  });

  it("regenerating an EDITED letter asks first and spends nothing", async () => {
    existing = { id: LETTER, edited: true };
    state.claude = async () => letterFixture("en");
    const res = await generateLetter({ jobId: JOB, language: "en", tone: "warm" });
    expect(res).toEqual({ ok: false, message: expect.stringMatching(/edited/), needsConfirm: true });
    expect(writeLetterWithClaude).not.toHaveBeenCalled();
    expect(find("cover_letters", "upsert")).toBeUndefined();
  });

  it("with confirmation, the edited letter is replaced and its edit flags reset", async () => {
    existing = { id: LETTER, edited: true, warnings: ["Redis"], body: "My own text" };
    state.claude = async () => letterFixture("en");
    const res = await generateLetter({ jobId: JOB, language: "en", tone: "warm", confirmReplace: true });
    expect(res.ok).toBe(true);
    expect(find("cover_letters", "upsert")![1]).toMatchObject({ edited: false, warnings: [] });
    expect(res.ok && res.letter).toMatchObject({ edited: false, warnings: [] });
  });

  it("an unedited letter is replaced without asking", async () => {
    existing = { id: LETTER, edited: false };
    state.claude = async () => letterFixture("en");
    expect((await generateLetter({ jobId: JOB, language: "en", tone: "warm" })).ok).toBe(true);
    expect(find("cover_letters", "upsert")).toBeDefined();
  });

  it("a letter that is mostly invented is not saved", async () => {
    state.claude = async () =>
      ({
        greeting: "Dear team,",
        paragraphs: ["I have 10 years on AWS.", "I wrote Terraform for Amazon.", "I led Redis at Trendyol.", "I worked at Kervan Logistics."],
        sign_off: "Best,",
      }) satisfies LetterApi;
    const res = await generateLetter({ jobId: JOB, language: "en", tone: "direct" });
    expect(res).toEqual({ ok: false, message: expect.stringMatching(/couldn't write a letter we could check/) });
    expect(find("cover_letters", "upsert")).toBeUndefined();
  });

  it("the prompt carries the job post inside <job_post>, and the approved bullet", async () => {
    state.claude = async () => letterFixture("tr");
    await generateLetter({ jobId: JOB, language: "tr", tone: "formal" });
    const [userId, msg, lang] = vi.mocked(writeLetterWithClaude).mock.calls[0];
    expect(userId).toBe(state.user!.id);
    expect(lang).toBe("tr");
    expect(msg).toMatch(/<job_post>\n[\s\S]*Rota Freight moves 40,000 parcels[\s\S]*\n<\/job_post>$/);
    expect(msg).toContain(APPROVED);
  });

  it("refuses without a session, or for a job without a post", async () => {
    state.user = null;
    expect(await generateLetter({ jobId: JOB, language: "en", tone: "warm" })).toEqual({ ok: false, message: expect.stringMatching(/session/) });
    state.user = { id: "u" };
    const base = state.handle;
    state.handle = (t, o) => (t === "jobs" ? { data: { id: JOB, title: "X", company: null, post_text: null, analysis: {} }, error: null } : base(t, o));
    expect(await generateLetter({ jobId: JOB, language: "en", tone: "warm" })).toEqual({ ok: false, message: expect.stringMatching(/no job post/) });
    expect(writeLetterWithClaude).not.toHaveBeenCalled();
  });

  it("rejects an unknown language or tone", async () => {
    expect((await generateLetter({ jobId: JOB, language: "de", tone: "warm" })).ok).toBe(false);
    expect((await generateLetter({ jobId: JOB, language: "en", tone: "cheeky" })).ok).toBe(false);
  });
});

describe("editLetter", () => {
  it("an edit is saved (never blocked) with its warnings", async () => {
    existing = { id: LETTER, job_id: JOB, language: "en", tone: "warm", body: "Old", edited: false, warnings: [], dropped: [], updated_at: "x" };
    const body = "Dear Rota Freight Hiring Team,\n\nAt Kervan Logistics I tuned Redis for 12 services.\n\nBest regards,\nLeyla Demir";
    const res = await editLetter({ id: LETTER, body });
    expect(res.ok).toBe(true);
    expect(find("cover_letters", "update")![1]).toEqual({ body, edited: true, warnings: ["12", "Redis"] });
  });

  it("an Arabic edit is checked against the source too", async () => {
    existing = { id: LETTER, job_id: JOB, language: "ar", tone: "warm", body: "Old", edited: false, warnings: [], dropped: [], updated_at: "x" };
    const res = await editLetter({ id: LETTER, body: "في Kervan Logistics استخدمتُ Redis لمدة ٩ سنوات." });
    expect(res.ok).toBe(true);
    expect(find("cover_letters", "update")![1]).toMatchObject({ warnings: ["9", "Redis"] });
  });
});
