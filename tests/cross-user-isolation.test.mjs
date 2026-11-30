// Cross-user isolation: user B must not be able to read, change, delete or insert
// into user A's data or files, and must not attach tailored bullets to A's experience.
// Runs against the real Supabase project:  npm run test:security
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

const A = { email: `iso-a-${stamp}@example.com`, db: createClient(url, anonKey, opts) };
const B = { email: `iso-b-${stamp}@example.com`, db: createClient(url, anonKey, opts) };

const PDF = () => new Blob(["%PDF-1.4 test"], { type: "application/pdf" });
const aFile = () => `${A.id}/cv.pdf`;
const bFile = () => `${B.id}/cv.pdf`;

// Rows owned by A, filled in by `before`.
const a = {};

const mustFail = (res, what) =>
  assert.ok(res.error, `${what} should have been rejected, got data: ${JSON.stringify(res.data)}`);
// Rejected BY RLS (42501), not by some other constraint: the payload is otherwise valid.
const mustBeDeniedByRls = (res, what) => {
  mustFail(res, what);
  assert.equal(res.error.code, "42501", `${what} failed for the wrong reason: ${res.error.code} ${res.error.message}`);
};
// RLS hides rows instead of erroring on select/update/delete: expect no rows back.
const mustSeeNothing = (res, what) => {
  assert.ok(!res.data || res.data.length === 0, `${what} leaked: ${JSON.stringify(res.data)}`);
};

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({
      email: u.email,
      password,
      email_confirm: true,
    });
    assert.ifError(error);
    u.id = data.user.id;
    const { error: signInError } = await u.db.auth.signInWithPassword({
      email: u.email,
      password,
    });
    assert.ifError(signInError);
  }

  // --- A builds a full data set (all through A's own, RLS-restricted client) ---
  const prof = await A.db.from("profiles").select("*").single(); // created by the signup trigger
  assert.ifError(prof.error);
  a.profile = prof.data;
  assert.equal(a.profile.user_id, A.id);

  const upd = await A.db
    .from("profiles")
    .update({ full_name: "Alice A", headline: "Engineer", cv_path: aFile() })
    .eq("id", a.profile.id)
    .select()
    .single();
  assert.ifError(upd.error);

  const exp = await A.db
    .from("experiences")
    .insert({
      profile_id: a.profile.id,
      role: "Engineer",
      company: "Acme",
      bullets: ["Built the billing service"],
    })
    .select()
    .single();
  assert.ifError(exp.error);
  a.experience = exp.data;

  const skill = await A.db
    .from("skills")
    .insert({ profile_id: a.profile.id, name: "TypeScript" })
    .select()
    .single();
  assert.ifError(skill.error);
  a.skill = skill.data;

  const job = await A.db
    .from("jobs")
    .insert({ user_id: A.id, title: "Senior Engineer", company: "Globex", post_text: "A job" })
    .select()
    .single();
  assert.ifError(job.error);
  a.job = job.data;

  const bullet = await A.db
    .from("tailored_bullets")
    .insert({
      job_id: a.job.id,
      experience_id: a.experience.id,
      bullet_index: 1, // 1-based position of `original` in the experience's bullets (0004)
      position: 0,
      original: "Built the billing service",
      rewritten: "Built the billing service used by 3 teams",
    })
    .select()
    .single();
  assert.ifError(bullet.error);
  a.bullet = bullet.data;

  const letter = await A.db
    .from("cover_letters")
    .insert({ job_id: a.job.id, language: "en", tone: "warm", body: "Dear team" })
    .select()
    .single();
  assert.ifError(letter.error);
  a.letter = letter.data;

  const up = await A.db.storage.from("cvs").upload(aFile(), PDF(), { contentType: "application/pdf" });
  assert.ifError(up.error);

  // a usage row for A, written the only legitimate way (service role)
  const res = await admin.rpc("reserve_ai_usage", { p_user_id: A.id, p_estimate_cents: 1 });
  assert.ifError(res.error);
});

after(async () => {
  // Storage objects first (deleting a user does not remove their files).
  await admin.storage.from("cvs").remove([aFile(), bFile()]);
  // Deleting the users cascades to profiles, experiences, skills, jobs, bullets, letters, usage.
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id);
});

// ---------- positive controls: the policies allow the owner ----------
test("control: A can read all of their own rows and file", async () => {
  for (const [table, id] of [
    ["profiles", a.profile.id],
    ["experiences", a.experience.id],
    ["skills", a.skill.id],
    ["jobs", a.job.id],
    ["tailored_bullets", a.bullet.id],
    ["cover_letters", a.letter.id],
  ]) {
    const r = await A.db.from(table).select("id").eq("id", id);
    assert.ifError(r.error);
    assert.equal(r.data.length, 1, `A should see own ${table} row`);
  }
  const dl = await A.db.storage.from("cvs").download(aFile());
  assert.ifError(dl.error);
});

// ---------- SELECT ----------
test("B cannot select any of A's rows", async () => {
  for (const [table, id] of [
    ["profiles", a.profile.id],
    ["experiences", a.experience.id],
    ["skills", a.skill.id],
    ["jobs", a.job.id],
    ["tailored_bullets", a.bullet.id],
    ["cover_letters", a.letter.id],
  ]) {
    const r = await B.db.from(table).select("*").eq("id", id);
    assert.ifError(r.error);
    mustSeeNothing(r, `select ${table}`);
  }
  // Unfiltered selects must only ever return B's own rows
  const profiles = await B.db.from("profiles").select("user_id");
  assert.deepEqual(profiles.data.map((p) => p.user_id), [B.id]);
  for (const table of ["experiences", "skills", "jobs", "tailored_bullets", "cover_letters", "ai_usage", "ai_reservations"]) {
    const r = await B.db.from(table).select("*");
    assert.ifError(r.error);
    assert.equal(r.data.length, 0, `B's unfiltered ${table} select must be empty`);
  }
});

// ---------- UPDATE ----------
test("B cannot update A's rows", async () => {
  const attempts = [
    ["profiles", a.profile.id, { full_name: "HACKED" }],
    ["experiences", a.experience.id, { role: "HACKED" }],
    ["skills", a.skill.id, { name: "HACKED" }],
    ["jobs", a.job.id, { title: "HACKED" }],
    ["jobs", a.job.id, { user_id: B.id }], // try to steal the job
    ["tailored_bullets", a.bullet.id, { rewritten: "HACKED" }],
    ["cover_letters", a.letter.id, { body: "HACKED" }],
  ];
  for (const [table, id, patch] of attempts) {
    const r = await B.db.from(table).update(patch).eq("id", id).select();
    mustSeeNothing(r, `update ${table} ${JSON.stringify(patch)}`);
  }
  // A's data is byte-for-byte unchanged
  const check = async (table, id, col, expected) => {
    const { data } = await admin.from(table).select(col).eq("id", id).single();
    assert.equal(data[col], expected, `${table}.${col} was modified`);
  };
  await check("profiles", a.profile.id, "full_name", "Alice A");
  await check("experiences", a.experience.id, "role", "Engineer");
  await check("skills", a.skill.id, "name", "TypeScript");
  await check("jobs", a.job.id, "title", "Senior Engineer");
  await check("jobs", a.job.id, "user_id", A.id);
  await check("tailored_bullets", a.bullet.id, "rewritten", "Built the billing service used by 3 teams");
  await check("cover_letters", a.letter.id, "body", "Dear team");
});

test("B cannot reassign their own rows to A", async () => {
  const bJob = await B.db
    .from("jobs")
    .insert({ user_id: B.id, title: "B job" })
    .select()
    .single();
  assert.ifError(bJob.error);
  mustFail(await B.db.from("jobs").update({ user_id: A.id }).eq("id", bJob.data.id), "move B's job to A");
  mustFail(await B.db.from("profiles").update({ user_id: A.id }).eq("user_id", B.id), "point B's profile at A");
});

// ---------- DELETE ----------
test("B cannot delete A's rows", async () => {
  for (const [table, id] of [
    ["cover_letters", a.letter.id],
    ["tailored_bullets", a.bullet.id],
    ["skills", a.skill.id],
    ["experiences", a.experience.id],
    ["jobs", a.job.id],
    ["profiles", a.profile.id],
  ]) {
    const r = await B.db.from(table).delete().eq("id", id).select();
    mustSeeNothing(r, `delete ${table}`);
    const { data } = await admin.from(table).select("id").eq("id", id);
    assert.equal(data.length, 1, `A's ${table} row was deleted`);
  }
});

// ---------- INSERT ----------
test("B cannot insert rows into A's account", async () => {
  mustFail(await B.db.from("profiles").insert({ user_id: A.id }), "insert profile for A");
  mustFail(
    await B.db.from("experiences").insert({ profile_id: a.profile.id, role: "x", company: "x" }),
    "insert experience into A's profile",
  );
  mustFail(
    await B.db.from("skills").insert({ profile_id: a.profile.id, name: "Injected" }),
    "insert skill into A's profile",
  );
  mustFail(await B.db.from("jobs").insert({ user_id: A.id, title: "Injected" }), "insert job for A");
  mustBeDeniedByRls(
    await B.db.from("tailored_bullets").insert({
      job_id: a.job.id,
      experience_id: a.experience.id,
      bullet_index: 1,
      original: "Built the billing service",
      rewritten: "x",
    }),
    "insert bullet onto A's job",
  );
  mustFail(
    await B.db
      .from("cover_letters")
      .insert({ job_id: a.job.id, language: "tr", tone: "formal", body: "x" }),
    "insert cover letter onto A's job",
  );
  mustFail(
    await B.db.from("ai_usage").insert({ user_id: B.id, month: "2026-01-01", cost_cents: 0 }),
    "insert ai_usage",
  );
});

test("B cannot attach a tailored bullet to A's experience (even on B's own job)", async () => {
  const bJob = await B.db
    .from("jobs")
    .insert({ user_id: B.id, title: "B job 2" })
    .select()
    .single();
  assert.ifError(bJob.error);
  mustBeDeniedByRls(
    await B.db.from("tailored_bullets").insert({
      job_id: bJob.data.id, // B's own job...
      experience_id: a.experience.id, // ...but A's experience
      bullet_index: 1,
      original: "Built the billing service",
      rewritten: "Stolen",
    }),
    "bullet on B's job pointing at A's experience",
  );
  const { data } = await admin
    .from("tailored_bullets")
    .select("id")
    .eq("experience_id", a.experience.id);
  assert.equal(data.length, 1, "only A's original bullet may reference A's experience");
});

test("A cannot attach a bullet from A's job to B's experience either", async () => {
  const bProf = await B.db.from("profiles").select("id").single();
  const bExp = await B.db
    .from("experiences")
    .insert({ profile_id: bProf.data.id, role: "B role", company: "B co", bullets: ["B's own bullet"] })
    .select()
    .single();
  assert.ifError(bExp.error);
  mustBeDeniedByRls(
    await A.db.from("tailored_bullets").insert({
      job_id: a.job.id,
      experience_id: bExp.data.id,
      bullet_index: 1,
      original: "B's own bullet",
      rewritten: "x",
    }),
    "bullet on A's job pointing at B's experience",
  );
});

// ---------- STORAGE ----------
test("B cannot read, list, overwrite, delete or sign A's CV file", async () => {
  mustFail(await B.db.storage.from("cvs").download(aFile()), "download A's CV");
  mustFail(await B.db.storage.from("cvs").createSignedUrl(aFile(), 60), "sign A's CV");

  const list = await B.db.storage.from("cvs").list(A.id);
  assert.ifError(list.error);
  assert.equal(list.data.length, 0, "B must not see A's files when listing");

  mustFail(
    await B.db.storage.from("cvs").upload(`${A.id}/evil.pdf`, PDF(), { contentType: "application/pdf" }),
    "upload into A's folder",
  );
  mustFail(
    await B.db.storage.from("cvs").upload(aFile(), PDF(), { contentType: "application/pdf", upsert: true }),
    "overwrite A's CV",
  );
  mustFail(
    await B.db.storage.from("cvs").move(aFile(), `${B.id}/stolen.pdf`),
    "move A's CV into B's folder",
  );
  mustFail(
    await B.db.storage.from("cvs").copy(aFile(), `${B.id}/copy.pdf`),
    "copy A's CV into B's folder",
  );

  const rm = await B.db.storage.from("cvs").remove([aFile()]);
  mustSeeNothing(rm, "remove A's CV");

  // File is still there and untouched
  const { data: files } = await admin.storage.from("cvs").list(A.id);
  assert.deepEqual(files.map((f) => f.name).sort(), ["cv.pdf"]);
});

test("control: B can use their own folder; private bucket has no public URL", async () => {
  const up = await B.db.storage.from("cvs").upload(bFile(), PDF(), { contentType: "application/pdf" });
  assert.ifError(up.error);
  const dl = await B.db.storage.from("cvs").download(bFile());
  assert.ifError(dl.error);

  // Files outside any user folder are not allowed
  mustFail(
    await B.db.storage.from("cvs").upload("loose.pdf", PDF(), { contentType: "application/pdf" }),
    "upload outside own folder",
  );

  // The bucket is private: the public URL must not serve A's file
  const { data } = admin.storage.from("cvs").getPublicUrl(aFile());
  const res = await fetch(data.publicUrl);
  assert.notEqual(res.status, 200, "private bucket must not serve files publicly");
});

// ---------- final integrity ----------
test("A's full data set is intact after all of B's attempts", async () => {
  for (const [table, id] of [
    ["profiles", a.profile.id],
    ["experiences", a.experience.id],
    ["skills", a.skill.id],
    ["jobs", a.job.id],
    ["tailored_bullets", a.bullet.id],
    ["cover_letters", a.letter.id],
  ]) {
    const r = await A.db.from(table).select("id").eq("id", id);
    assert.equal(r.data.length, 1, `A's ${table} row is gone`);
  }
  const dl = await A.db.storage.from("cvs").download(aFile());
  assert.ifError(dl.error);
});
