// PDF export: only the owner's data reaches an export, and the hourly export limit can't be
// bypassed or used against another user.
// Needs migration 0006_export_limit.sql.   npm run test:security
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
assert.ok(url && anonKey && serviceKey, "Set the Supabase env vars in .env.local");

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, opts);
const anon = createClient(url, anonKey, opts);
const password = "Test-password-123!";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const A = { email: `export-a-${stamp}@example.com`, db: createClient(url, anonKey, opts) };
const B = { email: `export-b-${stamp}@example.com`, db: createClient(url, anonKey, opts) };

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    assert.ifError(error);
    u.id = data.user.id;
    assert.ifError((await u.db.auth.signInWithPassword({ email: u.email, password })).error);
  }
  // A: profile with one experience, a saved job with one approved and one unapproved bullet, a letter
  const profile = await A.db.from("profiles").select("id").single();
  assert.ifError(profile.error);
  const exp = await A.db
    .from("experiences")
    .insert({ profile_id: profile.data.id, role: "Engineer", company: "Kervan", bullets: ["Built the API", "Ran on-call"] })
    .select("id")
    .single();
  assert.ifError(exp.error);
  A.expId = exp.data.id;
  const r = await A.db.rpc("save_match", {
    p_job_id: null,
    p_job: { title: "Backend Engineer", company: "Acme" },
    p_post_text: "x".repeat(100),
    p_score: 70,
    p_analysis: { matched_skills: [], missing_skills: [], dropped: [] },
    p_bullets: [
      { experience_id: A.expId, bullet_index: 1, original: "Built the API", rewritten: "Built the order API" },
      { experience_id: A.expId, bullet_index: 2, original: "Ran on-call", rewritten: "ZZ unapproved" },
    ],
  });
  assert.ifError(r.error);
  A.jobId = r.data;
  const approve = await A.db
    .from("tailored_bullets")
    .update({ accepted_text: "Built the order API" })
    .eq("job_id", A.jobId)
    .eq("bullet_index", 1)
    .select("id");
  assert.ifError(approve.error);
  assert.equal(approve.data.length, 1);
  const letter = await A.db.from("cover_letters").insert({ job_id: A.jobId, language: "ar", tone: "warm", body: "مرحباً فريق Acme،" }).select("id").single();
  assert.ifError(letter.error);
  A.letterId = letter.data.id;
});

after(async () => {
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id); // cascades
});

// ---------- the exact reads the export routes make ----------

test("CV export reads: A sees exactly the approved text; B sees none of A's data", async () => {
  // as the CV route loads them (loadApprovedBullets)
  const cols = "experience_id, bullet_index, original, accepted_text";
  const mine = await A.db.from("tailored_bullets").select(cols).eq("job_id", A.jobId).not("accepted_text", "is", null);
  assert.ifError(mine.error);
  assert.deepEqual(mine.data.map((b) => b.accepted_text), ["Built the order API"]);

  const job = await B.db.from("jobs").select("id, title, company, analysis").eq("id", A.jobId).maybeSingle();
  assert.ifError(job.error);
  assert.equal(job.data, null, "B can see A's job, so the route wouldn't 404");
  const theirs = await B.db.from("tailored_bullets").select(cols).eq("job_id", A.jobId);
  assert.deepEqual(theirs.data, []);
  const exps = await B.db.from("experiences").select("id, bullets").eq("id", A.expId);
  assert.deepEqual(exps.data, []);
  // B's own profile is never A's
  const prof = await B.db.from("profiles").select("full_name, email").maybeSingle();
  assert.notEqual(prof.data?.email, A.email);
});

test("letter export reads: B can't load A's letter or its job", async () => {
  const l = await B.db.from("cover_letters").select("id, job_id, language, body").eq("id", A.letterId).maybeSingle();
  assert.ifError(l.error);
  assert.equal(l.data, null);
  const j = await B.db.from("jobs").select("title, company").eq("id", A.jobId).maybeSingle();
  assert.equal(j.data, null);
  const own = await A.db.from("cover_letters").select("id, body").eq("id", A.letterId).maybeSingle();
  assert.equal(own.data?.body, "مرحباً فريق Acme،");
});

// ---------- claim_export (hourly limit) ----------

const limit = async () => Number((await admin.from("app_config").select("value").eq("key", "export_hourly_limit").single()).data.value);

test("claim_export needs a session and a valid kind", async () => {
  const r = await anon.rpc("claim_export", { p_kind: "cv" });
  assert.ok(r.error, "anon claimed an export");
  const bad = await A.db.rpc("claim_export", { p_kind: "zip" });
  assert.ok(bad.error, "accepted an unknown kind");
});

test("the limit is per user, and clients can't touch the log", async () => {
  const n = await limit();
  assert.ok(n >= 1);
  const ok = await A.db.rpc("claim_export", { p_kind: "cv" });
  assert.ifError(ok.error);
  assert.equal(ok.data, true);

  // fill A's hour up to the limit (service role only)
  const fill = Array.from({ length: n - 1 }, () => ({ user_id: A.id, kind: "letter" }));
  if (fill.length) assert.ifError((await admin.from("export_log").insert(fill)).error);
  const over = await A.db.rpc("claim_export", { p_kind: "letter" });
  assert.ifError(over.error);
  assert.equal(over.data, false, "A exported past the hourly limit");

  // A can't clear or forge history
  const del = await A.db.from("export_log").delete().eq("user_id", A.id).select();
  assert.ok(del.error || (del.data ?? []).length === 0, "A deleted their export log");
  const ins = await A.db.from("export_log").insert({ user_id: A.id, kind: "cv", created_at: "2000-01-01T00:00:00Z" });
  assert.ok(ins.error, "A wrote to the export log");
  const ins2 = await B.db.from("export_log").insert({ user_id: A.id, kind: "cv" });
  assert.ok(ins2.error, "B wrote into A's export log");

  // B is unaffected and can't see A's rows
  const b = await B.db.rpc("claim_export", { p_kind: "cv" });
  assert.equal(b.data, true);
  const seen = await B.db.from("export_log").select("user_id");
  assert.ok(seen.data.every((r) => r.user_id === B.id));
  assert.equal((await A.db.from("export_log").select("id")).data.length, n);
});

test("parallel claims can't overshoot the limit", async () => {
  const n = await limit();
  const used = (await admin.from("export_log").select("id").eq("user_id", B.id)).data.length;
  const tries = n - used + 5;
  const results = await Promise.all(Array.from({ length: tries }, () => B.db.rpc("claim_export", { p_kind: "cv" })));
  for (const r of results) assert.ifError(r.error);
  assert.equal(results.filter((r) => r.data === true).length, n - used);
  assert.equal((await admin.from("export_log").select("id").eq("user_id", B.id)).data.length, n);
});
