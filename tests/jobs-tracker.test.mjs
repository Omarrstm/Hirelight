// Tracker: status changes against the real database, and a user only ever sees their own jobs.
// Needs migration 0003_jobs_tracker.sql.   npm run test:security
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
const A = { email: `trk-a-${stamp}@example.com`, db: createClient(url, anonKey, opts), jobs: [] };
const B = { email: `trk-b-${stamp}@example.com`, db: createClient(url, anonKey, opts), jobs: [] };

const COLS = "id, user_id, title, status, status_changed_at, updated_at";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adminRow = async (id) => (await admin.from("jobs").select(COLS).eq("id", id).single()).data;

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    assert.ifError(error);
    u.id = data.user.id;
    assert.ifError((await u.db.auth.signInWithPassword({ email: u.email, password })).error);
  }
  for (const [u, titles] of [[A, ["A one", "A two", "A three"]], [B, ["B one"]]]) {
    const { data, error } = await u.db
      .from("jobs")
      .insert(titles.map((title) => ({ user_id: u.id, title, company: "Co" })))
      .select(COLS);
    assert.ifError(error);
    u.jobs = data;
  }
});

after(async () => {
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id); // cascades to jobs
});

// ---------- isolation ----------
test("the tracker query returns only the caller's own jobs", async () => {
  for (const [me, other] of [[A, B], [B, A]]) {
    // the exact query listJobs runs, and an unfiltered one
    for (const q of [
      me.db.from("jobs").select(COLS).eq("user_id", me.id).order("status_changed_at", { ascending: false }),
      me.db.from("jobs").select(COLS),
    ]) {
      const { data, error } = await q;
      assert.ifError(error);
      assert.deepEqual(data.map((j) => j.user_id).filter((id) => id !== me.id), [], "saw another user's job");
      assert.equal(data.length, me.jobs.length);
    }
    // asking for the other user's jobs directly returns nothing
    const r = await me.db.from("jobs").select("id").eq("user_id", other.id);
    assert.ifError(r.error);
    assert.equal(r.data.length, 0);
  }
});

test("B cannot change the status of, edit, or delete A's job", async () => {
  const target = A.jobs[0];
  const before = await adminRow(target.id);

  const moved = await B.db.from("jobs").update({ status: "rejected" }).eq("id", target.id).select();
  assert.ok(!moved.data?.length, `B moved A's job: ${JSON.stringify(moved.data)}`);
  const edited = await B.db.from("jobs").update({ title: "HACKED" }).eq("id", target.id).select();
  assert.ok(!edited.data?.length, "B edited A's job");
  const deleted = await B.db.from("jobs").delete().eq("id", target.id).select();
  assert.ok(!deleted.data?.length, "B deleted A's job");

  assert.deepEqual(await adminRow(target.id), before, "A's job changed");
});

test("B cannot create a job in A's account", async () => {
  const r = await B.db.from("jobs").insert({ user_id: A.id, title: "Injected" });
  assert.ok(r.error, "insert for A should fail");
});

// ---------- status changes ----------
test("A can move a job through every column; status_changed_at moves forward", async () => {
  const id = A.jobs[1].id;
  let last = (await adminRow(id)).status_changed_at;
  for (const status of ["applied", "interview", "offer", "rejected", "saved"]) {
    await sleep(20);
    const { data, error } = await A.db.from("jobs").update({ status }).eq("id", id).select(COLS).single();
    assert.ifError(error);
    assert.equal(data.status, status);
    assert.ok(Date.parse(data.status_changed_at) > Date.parse(last), `status_changed_at didn't move for ${status}`);
    last = data.status_changed_at;
  }
});

test("an invalid status is rejected by the database", async () => {
  const id = A.jobs[2].id;
  for (const status of ["hired", "Applied", ""]) {
    const r = await A.db.from("jobs").update({ status }).eq("id", id).select();
    assert.ok(r.error, `status ${JSON.stringify(status)} should be rejected`);
  }
  assert.equal((await adminRow(id)).status, "saved");
});

test("editing only the title keeps status_changed_at", async () => {
  const id = A.jobs[2].id;
  const before = await adminRow(id);
  await sleep(20);
  const { data, error } = await A.db.from("jobs").update({ title: "A three (edited)" }).eq("id", id).select(COLS).single();
  assert.ifError(error);
  assert.equal(data.status_changed_at, before.status_changed_at);
  assert.ok(Date.parse(data.updated_at) > Date.parse(before.updated_at), "updated_at should still move");
});

test("setting the same status again keeps status_changed_at", async () => {
  const id = A.jobs[2].id;
  const before = await adminRow(id);
  const { data } = await A.db.from("jobs").update({ status: before.status }).eq("id", id).select(COLS).single();
  assert.equal(data.status_changed_at, before.status_changed_at);
});

test("clients can't forge status_changed_at", async () => {
  const id = A.jobs[2].id;
  const before = await adminRow(id);
  const forged = "2001-01-01T00:00:00+00:00";

  const upd = await A.db.from("jobs").update({ status_changed_at: forged }).eq("id", id).select(COLS).single();
  assert.ifError(upd.error);
  assert.equal(upd.data.status_changed_at, before.status_changed_at, "update forged the timestamp");

  const ins = await A.db.from("jobs").insert({ user_id: A.id, title: "Forged", status_changed_at: forged }).select(COLS).single();
  assert.ifError(ins.error);
  assert.ok(Date.parse(ins.data.status_changed_at) > Date.parse("2026-01-01"), "insert forged the timestamp");
  A.jobs.push(ins.data);
});

test("title and text length limits are enforced in the database", async () => {
  for (const bad of [{ title: "   " }, { title: "x".repeat(201) }, { title: "ok", company: "c".repeat(201) }, { title: "ok", post_text: "p".repeat(20_001) }]) {
    const r = await A.db.from("jobs").insert({ user_id: A.id, ...bad });
    assert.ok(r.error, `should reject ${Object.keys(bad).join("+")} of length ${Object.values(bad).at(-1).length}`);
  }
});
