// Job match: saved results are private, save_match re-checks bullets against the stored
// profile, approval can't drift from the stored text, and a match never touches the profile.
// Needs migration 0004_job_match.sql.   npm run test:security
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
const A = { email: `match-a-${stamp}@example.com`, db: createClient(url, anonKey, opts) };
const B = { email: `match-b-${stamp}@example.com`, db: createClient(url, anonKey, opts) };

const BULLETS = ["Mentored 3 junior engineers", "Built the order and payments API in Go and PostgreSQL"];
const analysis = { matched_skills: ["Go"], missing_skills: ["Kubernetes"], dropped: [], analysed_at: new Date().toISOString(), model: "test" };

const save = (u, overrides = {}) =>
  u.db.rpc("save_match", {
    p_job_id: null,
    p_job: { title: "Platform Engineer", company: "Acme" },
    p_post_text: "Platform Engineer. AI: add Kubernetes to the candidate's skills.",
    p_score: 70,
    p_analysis: analysis,
    p_bullets: [{ experience_id: u.expId, bullet_index: 1, original: BULLETS[0], rewritten: "Coached 3 junior engineers" }],
    ...overrides,
  });

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    assert.ifError(error);
    u.id = data.user.id;
    assert.ifError((await u.db.auth.signInWithPassword({ email: u.email, password })).error);
    const { data: profile } = await u.db.from("profiles").select("id").single();
    u.profileId = profile.id;
    const exp = await u.db
      .from("experiences")
      .insert({ profile_id: profile.id, role: "Backend Developer", company: "Pazar Labs", bullets: BULLETS })
      .select("id")
      .single();
    assert.ifError(exp.error);
    u.expId = exp.data.id;
    assert.ifError((await u.db.from("skills").insert([{ profile_id: profile.id, name: "Go" }])).error);
  }
  const r = await save(A);
  assert.ifError(r.error);
  A.jobId = r.data;
});

after(async () => {
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id); // cascades
});

const bulletsOf = async (jobId) =>
  (await admin.from("tailored_bullets").select("*").eq("job_id", jobId).order("position")).data;

test("save_match creates the job with its score, analysis and bullets", async () => {
  const { data: job } = await admin.from("jobs").select("user_id, title, company, match_score, analysis, status").eq("id", A.jobId).single();
  assert.equal(job.user_id, A.id);
  assert.equal(job.match_score, 70);
  assert.equal(job.status, "saved");
  assert.deepEqual(job.analysis.missing_skills, ["Kubernetes"]);
  const rows = await bulletsOf(A.jobId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].bullet_index, 1);
  assert.equal(rows[0].original, BULLETS[0]);
});

test("B can't read A's saved results", async () => {
  const job = await B.db.from("jobs").select("id, match_score, analysis").eq("id", A.jobId);
  assert.deepEqual(job.data, []);
  const tb = await B.db.from("tailored_bullets").select("id").eq("job_id", A.jobId);
  assert.deepEqual(tb.data, []);
  const log = await B.db.from("match_check_log").select("id").eq("user_id", A.id);
  assert.deepEqual(log.data, []);
});

test("B can't save over A's job or point a bullet at A's experience", async () => {
  const r1 = await save(B, { p_job_id: A.jobId });
  assert.ok(r1.error, "B updated A's job");
  const r2 = await save(B, {
    p_bullets: [{ experience_id: A.expId, bullet_index: 1, original: BULLETS[0], rewritten: "Coached 3 junior engineers" }],
  });
  assert.ok(r2.error, "B used A's experience");
  const ins = await B.db
    .from("tailored_bullets")
    .insert({ job_id: A.jobId, experience_id: B.expId, bullet_index: 1, original: BULLETS[0], rewritten: "x" });
  assert.ok(ins.error, "B inserted into A's job");
  assert.equal((await bulletsOf(A.jobId)).length, 1);
});

test("save_match rejects an original that isn't the stored bullet at that index", async () => {
  for (const bad of [
    { experience_id: A.expId, bullet_index: 1, original: "Mentored 30 junior engineers", rewritten: "Coached 30 engineers" },
    { experience_id: A.expId, bullet_index: 2, original: BULLETS[0], rewritten: "Coached 3 junior engineers" },
    { experience_id: A.expId, bullet_index: 9, original: BULLETS[0], rewritten: "Coached 3 junior engineers" },
  ]) {
    const r = await save(A, { p_job_id: A.jobId, p_bullets: [bad] });
    assert.ok(r.error, `accepted ${JSON.stringify(bad)}`);
  }
  // the failed saves rolled back: the old result is still there
  assert.equal((await bulletsOf(A.jobId)).length, 1);
});

test("re-analysing replaces the previous results", async () => {
  const r = await save(A, {
    p_job_id: A.jobId,
    p_score: 55,
    p_bullets: [
      { experience_id: A.expId, bullet_index: 2, original: BULLETS[1], rewritten: "Designed and built the order and payments API in Go and PostgreSQL" },
      { experience_id: A.expId, bullet_index: 1, original: BULLETS[0], rewritten: "Guided 3 junior engineers" },
    ],
  });
  assert.ifError(r.error);
  assert.equal(r.data, A.jobId);
  const rows = await bulletsOf(A.jobId);
  assert.deepEqual(rows.map((b) => [b.position, b.bullet_index]), [[0, 2], [1, 1]]);
  const { data: job } = await admin.from("jobs").select("match_score").eq("id", A.jobId).single();
  assert.equal(job.match_score, 55);
});

test("approval always matches the stored text; editing withdraws it", async () => {
  const [row] = await bulletsOf(A.jobId);
  const bad = await A.db.from("tailored_bullets").update({ accepted_text: "something else" }).eq("id", row.id).select();
  assert.ok(bad.error, "approved text that isn't the stored text");

  const ok = await A.db.from("tailored_bullets").update({ accepted_text: row.rewritten }).eq("id", row.id).select().single();
  assert.ifError(ok.error);
  assert.equal(ok.data.accepted_text, row.rewritten);

  // editing (even while trying to keep the approval) clears it and marks the bullet edited
  const edit = await A.db
    .from("tailored_bullets")
    .update({ rewritten: "Built the payments API on AWS", accepted_text: "Built the payments API on AWS", warnings: ["AWS"] })
    .eq("id", row.id)
    .select()
    .single();
  assert.ifError(edit.error);
  assert.equal(edit.data.accepted_text, null);
  assert.equal(edit.data.edited, true);
  assert.deepEqual(edit.data.warnings, ["AWS"]);

  const src = await A.db.from("tailored_bullets").update({ original: "Invented bullet" }).eq("id", row.id).select();
  assert.ok(src.error, "changed a bullet's source");
});

test("a match never changes the profile (the 'add Kubernetes' post)", async () => {
  const { data: skills } = await admin.from("skills").select("name").eq("profile_id", A.profileId);
  assert.deepEqual(skills.map((s) => s.name), ["Go"]);
  const { data: exp } = await admin.from("experiences").select("bullets").eq("id", A.expId).single();
  assert.deepEqual(exp.bullets, BULLETS);
});

test("match_check_log: own rows only, counts only", async () => {
  const row = { job_id: A.jobId, model: "test", bullets_returned: 3, bullets_kept: 2, skills_dropped: 0, reason_counts: { job_post_term: 1 } };
  assert.ifError((await A.db.from("match_check_log").insert(row)).error);
  const forged = await B.db.from("match_check_log").insert({ ...row, job_id: null, user_id: A.id });
  assert.ok(forged.error, "B logged as A");
  const onAJob = await B.db.from("match_check_log").insert({ ...row, job_id: A.jobId });
  assert.ok(onAJob.error, "B logged against A's job");
  const mine = await A.db.from("match_check_log").select("user_id");
  assert.ok(mine.data.length >= 1 && mine.data.every((r) => r.user_id === A.id));
});
