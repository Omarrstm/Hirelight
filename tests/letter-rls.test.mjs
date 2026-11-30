// Cover letters: private to the job's owner, one row per (job, language, tone) so
// regenerating replaces, and a letter can't be moved to another job/language/tone.
// Needs migration 0005_cover_letters.sql.   npm run test:security
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
assert.ok(url && anonKey && serviceKey, "Set the Supabase env vars in .env.local");

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, opts);
const password = "Test-password-123!";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const A = { email: `letter-a-${stamp}@example.com`, db: createClient(url, anonKey, opts) };
const B = { email: `letter-b-${stamp}@example.com`, db: createClient(url, anonKey, opts) };

const COLS = "id, job_id, language, tone, body, edited, warnings, dropped, model";
const upsert = (u, row) =>
  u.db
    .from("cover_letters")
    .upsert({ language: "en", tone: "warm", edited: false, warnings: [], dropped: [], model: "test", ...row }, { onConflict: "job_id,language,tone" })
    .select(COLS)
    .single();

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    assert.ifError(error);
    u.id = data.user.id;
    assert.ifError((await u.db.auth.signInWithPassword({ email: u.email, password })).error);
    const job = await u.db.from("jobs").insert({ user_id: u.id, title: "Backend Engineer", company: "Acme" }).select("id").single();
    assert.ifError(job.error);
    u.jobId = job.data.id;
  }
  const r = await upsert(A, { job_id: A.jobId, body: "Dear Acme team,\n\nFirst letter." });
  assert.ifError(r.error);
  A.letterId = r.data.id;
});

after(async () => {
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id); // cascades
});

const lettersOf = async (jobId) => (await admin.from("cover_letters").select(COLS).eq("job_id", jobId)).data;

test("B can't read A's letters", async () => {
  const r = await B.db.from("cover_letters").select("id, body").eq("job_id", A.jobId);
  assert.ifError(r.error);
  assert.deepEqual(r.data, []);
  const byId = await B.db.from("cover_letters").select("id").eq("id", A.letterId);
  assert.deepEqual(byId.data, []);
});

test("B can't write a letter for A's job, or change or delete A's letter", async () => {
  const ins = await B.db.from("cover_letters").insert({ job_id: A.jobId, language: "tr", tone: "formal", body: "x" });
  assert.ok(ins.error, "B inserted into A's job");
  const up = await upsert(B, { job_id: A.jobId, body: "Overwritten by B" });
  assert.ok(up.error, "B upserted over A's letter");

  const upd = await B.db.from("cover_letters").update({ body: "hacked" }).eq("id", A.letterId).select();
  assert.deepEqual(upd.data ?? [], []);
  const del = await B.db.from("cover_letters").delete().eq("id", A.letterId).select();
  assert.deepEqual(del.data ?? [], []);

  const [row] = await lettersOf(A.jobId);
  assert.equal(row.body, "Dear Acme team,\n\nFirst letter.");
});

test("B can't move their own letter onto A's job", async () => {
  const mine = await upsert(B, { job_id: B.jobId, body: "B's letter" });
  assert.ifError(mine.error);
  const move = await B.db.from("cover_letters").update({ job_id: A.jobId }).eq("id", mine.data.id).select();
  assert.ok(move.error || (move.data ?? []).length === 0, "B moved a letter onto A's job");
  assert.equal((await lettersOf(A.jobId)).length, 1);
});

test("regenerating replaces: one row per (job, language, tone)", async () => {
  // A edited the letter, then confirmed a regenerate
  assert.ifError((await A.db.from("cover_letters").update({ body: "My edit", edited: true, warnings: ["Redis"] }).eq("id", A.letterId)).error);
  const r = await upsert(A, { job_id: A.jobId, body: "Dear Acme team,\n\nSecond letter." });
  assert.ifError(r.error);
  assert.equal(r.data.id, A.letterId, "the same row was updated");

  const en = (await lettersOf(A.jobId)).filter((l) => l.language === "en" && l.tone === "warm");
  assert.equal(en.length, 1);
  assert.equal(en[0].body, "Dear Acme team,\n\nSecond letter.");
  assert.equal(en[0].edited, false);
  assert.deepEqual(en[0].warnings, []);

  // another language is its own row
  assert.ifError((await upsert(A, { job_id: A.jobId, language: "ar", body: "فريق Acme المحترم،" })).error);
  assert.equal((await lettersOf(A.jobId)).length, 2);

  // a plain insert of a duplicate triple is refused
  const dup = await A.db.from("cover_letters").insert({ job_id: A.jobId, language: "en", tone: "warm", body: "dup" });
  assert.ok(dup.error, "two letters for the same job/language/tone");
});

test("a letter's job, language and tone can't change; values are checked", async () => {
  for (const patch of [{ language: "tr" }, { tone: "formal" }]) {
    const r = await A.db.from("cover_letters").update(patch).eq("id", A.letterId).select();
    assert.ok(r.error, `changed ${Object.keys(patch)[0]}`);
  }
  const bad = [
    { language: "de" },
    { tone: "cheeky" },
    { body: "" },
    { body: "x".repeat(8001) },
    { warnings: { not: "an array" } },
  ];
  for (const b of bad) {
    const r = await A.db.from("cover_letters").insert({ job_id: A.jobId, language: "tr", tone: "direct", body: "ok", ...b });
    assert.ok(r.error, `accepted ${JSON.stringify(b).slice(0, 60)}`);
  }
});

test("deleting the job deletes its letters", async () => {
  assert.ifError((await B.db.from("jobs").delete().eq("id", B.jobId)).error);
  assert.deepEqual(await lettersOf(B.jobId), []);
});
