import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { APPROVED_1, cvProfile, KERVAN_1, KERVAN_2, KERVAN_3, PAZAR_1, readLines, readPdf, squash, STALE_APPROVED, UNAPPROVED } from "./export-helpers";
import { EXP_IDS } from "./match-helpers";
import { letterDate } from "@/lib/export/html";

// The export routes end to end: DB rows (as RLS would return them) -> route -> real
// Chromium PDF -> extracted text. Only the Supabase client is faked.

const JOB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LETTER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROFILE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  user: { id: "u-a" } as { id: string } | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
  claim: true as boolean,
  selects: [] as { table: string; cols: string }[],
  renders: 0,
  aiConstructed: 0,
}));

/** A tiny PostgREST-like query: column projection, eq, `not is null`, order, single rows. */
class Query implements PromiseLike<{ data: Row[]; error: null }> {
  private rows: Row[];
  private cols: string[] = [];
  constructor(private table: string) {
    this.rows = [...(state.tables[table] ?? [])];
  }
  select(cols: string) {
    state.selects.push({ table: this.table, cols });
    this.cols = cols.split(",").map((c) => c.trim());
    return this;
  }
  eq(col: string, v: unknown) {
    this.rows = this.rows.filter((r) => r[col] === v);
    return this;
  }
  not(col: string, op: string, v: unknown) {
    if (op !== "is" || v !== null) throw new Error("unsupported filter");
    this.rows = this.rows.filter((r) => r[col] !== null && r[col] !== undefined);
    return this;
  }
  order() {
    return this;
  }
  private project(): Row[] {
    return this.rows.map((r) => Object.fromEntries(this.cols.map((c) => [c, r[c] ?? null])));
  }
  async maybeSingle() {
    const p = this.project();
    return { data: p[0] ?? null, error: null };
  }
  then<T1, T2>(ok?: ((v: { data: Row[]; error: null }) => T1 | PromiseLike<T1>) | null, bad?: ((e: unknown) => T2 | PromiseLike<T2>) | null) {
    return Promise.resolve({ data: this.project(), error: null as null }).then(ok, bad);
  }
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (t: string) => new Query(t),
    rpc: async (fn: string, args: { p_kind: string }) => {
      if (fn !== "claim_export" || !["cv", "letter"].includes(args.p_kind)) throw new Error(`unexpected rpc ${fn}`);
      return { data: state.claim, error: null };
    },
  }),
}));

// Any attempt to construct an Anthropic client during export fails the test.
vi.mock("@anthropic-ai/sdk", () => {
  class Anthropic {
    constructor() {
      state.aiConstructed++;
      throw new Error("AI must not be called during export");
    }
  }
  return { default: Anthropic, Anthropic };
});

vi.mock("@/lib/export/pdf", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/export/pdf")>();
  return {
    ...real,
    htmlToPdf: async (...a: Parameters<typeof real.htmlToPdf>) => {
      state.renders++;
      return real.htmlToPdf(...a);
    },
  };
});

const cvRoute = await import("@/app/api/export/cv/route");
const letterRoute = await import("@/app/api/export/letter/route");
const { closeBrowser } = await import("@/lib/export/pdf");
afterAll(() => closeBrowser());

const arLetter = async () => {
  const j = JSON.parse(await readFile(new URL("../fixtures/letter/letter-ar.json", import.meta.url), "utf8")) as {
    greeting: string;
    paragraphs: string[];
    sign_off: string;
  };
  return { ...j, body: [j.greeting, ...j.paragraphs, `${j.sign_off}\nLeyla Demir`].join("\n\n") };
};

async function seedOwner() {
  const p = await cvProfile();
  state.tables = {
    jobs: [{ id: JOB, title: "Senior Backend Engineer (Go)", company: "Rota Freight", analysis: { matched_skills: ["Kafka"], missing_skills: [] } }],
    profiles: [{ id: PROFILE, full_name: p.full_name, headline: p.headline, email: p.email, location: p.location, languages: p.languages }],
    experiences: p.experiences.map((e, i) => ({
      id: e.id, profile_id: PROFILE, role: e.role, company: e.company, position: i,
      start_date: null, start_precision: null, end_date: null, end_precision: null, bullets: e.bullets,
    })),
    skills: p.skills.map((name) => ({ profile_id: PROFILE, name })),
    tailored_bullets: [
      { job_id: JOB, experience_id: EXP_IDS[0], bullet_index: 1, original: KERVAN_1, rewritten: APPROVED_1, accepted_text: APPROVED_1, warnings: [] },
      // approved, but the profile bullet changed afterwards
      { job_id: JOB, experience_id: EXP_IDS[0], bullet_index: 2, original: `${KERVAN_2} (old)`, rewritten: STALE_APPROVED, accepted_text: STALE_APPROVED, warnings: [] },
      // suggested, never approved
      { job_id: JOB, experience_id: EXP_IDS[0], bullet_index: 3, original: KERVAN_3, rewritten: UNAPPROVED, accepted_text: null, warnings: [] },
      { job_id: JOB, experience_id: EXP_IDS[1], bullet_index: 1, original: PAZAR_1, rewritten: `${UNAPPROVED} 2`, accepted_text: null, warnings: [] },
    ],
    cover_letters: [{ id: LETTER, job_id: JOB, language: "ar", tone: "warm", body: (await arLetter()).body }],
  };
}

/** What user B's session sees: their own (empty) profile, none of A's jobs, bullets or letters. */
function asOtherUser() {
  state.user = { id: "u-b" };
  state.tables = {
    jobs: [],
    tailored_bullets: [],
    cover_letters: [],
    profiles: [{ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", full_name: "B", headline: null, email: null, location: null, languages: [] }],
    experiences: [],
    skills: [],
  };
}

const get = (route: { GET: (r: Request) => Promise<Response> }, qs: string) => route.GET(new Request(`http://localhost/api/export/x?${qs}`));

beforeEach(async () => {
  state.user = { id: "u-a" };
  state.claim = true;
  state.selects = [];
  state.renders = 0;
  state.aiConstructed = 0;
  await seedOwner();
});

describe("GET /api/export/cv", () => {
  it("exports approved text and originals, and no unapproved or out-of-date text", async () => {
    const res = await get(cvRoute, `jobId=${JOB}&size=a4`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Content-Disposition")).toBe(
      `attachment; filename="Leyla Demir CV Rota Freight.pdf"; filename*=UTF-8''${encodeURIComponent("Leyla Demir – CV – Rota Freight.pdf")}`,
    );

    const pdf = await readPdf(new Uint8Array(await res.arrayBuffer()));
    expect(pdf.flat).toContain(squash(APPROVED_1));
    expect(pdf.flat).toContain(squash(KERVAN_2)); // stale approval -> current bullet
    expect(pdf.flat).toContain(squash(KERVAN_3)); // unapproved -> original
    expect(pdf.flat).toContain(squash(PAZAR_1));
    expect(pdf.text).not.toContain("ZZUNAPPROVED");
    expect(pdf.text).not.toContain("ZZSTALE");
    expect(pdf.flat).not.toContain(squash(KERVAN_1)); // replaced by its approved version

    // header, sections in order, matched skill first
    expect(pdf.flat).toContain("Leyla Demir");
    expect(pdf.flat).toContain("leyla@example.com · Istanbul");
    const at = (s: string) => pdf.flat.indexOf(s);
    expect(at("Experience")).toBeGreaterThan(0);
    expect(at("Skills")).toBeGreaterThan(at("Experience"));
    expect(at("Languages")).toBeGreaterThan(at("Skills"));
    expect(pdf.flat.slice(at("Skills"))).toMatch(/^SKILLS Kafka,|^Skills Kafka,/i);
    expect(pdf.flat).toContain("Turkish, English, Arabic");

    // ATS: real text, no images; A4
    expect(pdf.images).toBe(0);
    expect(pdf.size).toEqual([595, 842]);
    expect(state.aiConstructed).toBe(0);
  }, 60_000);

  it("never asks the database for unapproved suggestion text", async () => {
    await get(cvRoute, `jobId=${JOB}`);
    const tb = state.selects.filter((s) => s.table === "tailored_bullets");
    expect(tb.length).toBe(1);
    expect(tb[0].cols).not.toMatch(/\brewritten\b/);
    expect(tb[0].cols).toMatch(/\baccepted_text\b/);
  }, 60_000);

  it("makes a US Letter page", async () => {
    const res = await get(cvRoute, `jobId=${JOB}&size=letter`);
    const pdf = await readPdf(new Uint8Array(await res.arrayBuffer()));
    expect(pdf.size).toEqual([612, 792]);
  }, 60_000);

  it("refuses signed-out, bad input, and over-limit requests without rendering", async () => {
    expect((await get(cvRoute, `jobId=not-a-uuid`)).status).toBe(400);
    expect((await get(cvRoute, `jobId=${JOB}&size=a3`)).status).toBe(400);
    state.claim = false;
    const limited = await get(cvRoute, `jobId=${JOB}`);
    expect(limited.status).toBe(429);
    expect((await limited.json()).code).toBe("rate_limited");
    state.user = null;
    expect((await get(cvRoute, `jobId=${JOB}`)).status).toBe(401);
    expect(state.renders).toBe(0);
  });

  it("user B gets 404 for A's job, not B's own CV", async () => {
    asOtherUser();
    const res = await get(cvRoute, `jobId=${JOB}`);
    expect(res.status).toBe(404);
    expect(state.renders).toBe(0);
  });
});

describe("GET /api/export/letter", () => {
  it("exports the stored Arabic letter right to left", async () => {
    const res = await get(letterRoute, `id=${LETTER}&size=a4&tz=Europe/Istanbul`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("(AR).pdf");
    const text = squash((await readLines(new Uint8Array(await res.arrayBuffer()), "rtl")).join(" "));
    const { paragraphs } = await arLetter();
    for (const p of paragraphs) expect(text).toContain(squash(p));
    expect(text).toContain("الموضوع: وظيفة Senior Backend Engineer (Go) لدى Rota Freight");
    expect(text).toContain(letterDate("ar", new Date(), "Europe/Istanbul")); // today, in the user's zone
    expect(state.aiConstructed).toBe(0);
  }, 60_000);

  it("user B gets 404 for A's letter", async () => {
    asOtherUser();
    const res = await get(letterRoute, `id=${LETTER}`);
    expect(res.status).toBe(404);
    expect(state.renders).toBe(0);
  });

  it("refuses signed-out and bad requests", async () => {
    expect((await get(letterRoute, `id=x`)).status).toBe(400);
    state.user = null;
    expect((await get(letterRoute, `id=${LETTER}`)).status).toBe(401);
    expect(state.renders).toBe(0);
  });
});
