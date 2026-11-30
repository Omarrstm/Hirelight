// save_profile (migration 0002): one transactional save that RLS still applies to.
// Runs against the real Supabase project:  npm run test:security
// Skips with a message until 0002 is pushed (`npx supabase db push`).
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
const A = { email: `sp-a-${stamp}@example.com`, db: createClient(url, anonKey, opts) };
const B = { email: `sp-b-${stamp}@example.com`, db: createClient(url, anonKey, opts) };

let migrated = true;

const payload = (uid, experiences, extra = {}) => ({
  full_name: "Leyla Demir",
  headline: "Backend Engineer",
  email: "leyla@example.com",
  location: "Izmir",
  languages: ["Turkish (native)", "English (C1)"],
  skills: ["Go", "Kafka", "go"], // case-duplicate is collapsed
  cv_path: `${uid}/cv-1.pdf`,
  experiences,
  ...extra,
});
const exp = (over = {}) => ({
  role: "Senior Backend Engineer", company: "Kervan Logistics",
  start_date: "2022-03-01", start_precision: "month", end_date: null, end_precision: null,
  bullets: ["Led the migration"], ...over,
});

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    assert.ifError(error);
    u.id = data.user.id;
    assert.ifError((await u.db.auth.signInWithPassword({ email: u.email, password })).error);
  }
  const probe = await A.db.rpc("save_profile", { p_profile: payload(A.id, []) });
  if (probe.error && (probe.error.code === "PGRST202" || /could not find the function/i.test(probe.error.message))) {
    migrated = false;
    console.log("save_profile not found: push migration 0002 first (npx supabase db push). Skipping.");
  }
});

after(async () => {
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id);
});

const t = (name, fn) => test(name, async (ctx) => (migrated ? fn() : ctx.skip("migration 0002 not pushed")));

t("saves profile, ordered experiences with date precision, and skills in one call", async () => {
  const { error } = await A.db.rpc("save_profile", {
    p_profile: payload(A.id, [
      exp(),
      exp({ role: "Intern", company: "Ege University", start_date: "2018-01-01", start_precision: "year", end_date: "2018-01-01", end_precision: "year" }),
    ]),
  });
  assert.ifError(error);
  const prof = await A.db.from("profiles").select("id, full_name, languages, cv_path").single();
  assert.equal(prof.data.full_name, "Leyla Demir");
  assert.deepEqual(prof.data.languages, ["Turkish (native)", "English (C1)"]);
  assert.equal(prof.data.cv_path, `${A.id}/cv-1.pdf`);
  const exps = await A.db.from("experiences").select("role, position, start_precision, end_date").order("position");
  assert.deepEqual(exps.data.map((e) => [e.role, e.position, e.start_precision]), [
    ["Senior Backend Engineer", 0, "month"],
    ["Intern", 1, "year"],
  ]);
  assert.equal(exps.data[0].end_date, null); // current role
  const skills = await A.db.from("skills").select("name");
  assert.equal(skills.data.length, 2);
});

t("updates roles by id and deletes roles left out", async () => {
  const prior = await A.db.from("experiences").select("id, role").order("position");
  const keep = prior.data[0];
  const { error } = await A.db.rpc("save_profile", {
    p_profile: payload(A.id, [exp({ id: keep.id, role: "Staff Backend Engineer" })]),
  });
  assert.ifError(error);
  const after = await A.db.from("experiences").select("id, role");
  assert.deepEqual(after.data, [{ id: keep.id, role: "Staff Backend Engineer" }]);
});

t("accepts 'Mar 2021 – 2021' (year-precision end in the start's year)", async () => {
  const { error } = await A.db.rpc("save_profile", {
    p_profile: payload(A.id, [exp({ start_date: "2021-03-01", start_precision: "month", end_date: "2021-01-01", end_precision: "year" })]),
  });
  assert.ifError(error);
});

t("rejects a date stored with an invented month for year precision", async () => {
  const { error } = await A.db.rpc("save_profile", {
    p_profile: payload(A.id, [exp({ start_date: "2019-06-01", start_precision: "year" })]),
  });
  assert.ok(error, "year precision with a month must be rejected");
});

t("rejects a cv_path outside the caller's folder", async () => {
  const { error } = await A.db.rpc("save_profile", { p_profile: payload(A.id, [], { cv_path: `${B.id}/cv-1.pdf` }) });
  assert.ok(error, "cv_path in another user's folder must be rejected");
});

t("user B cannot overwrite A's experience by sending A's id", async () => {
  const aExp = (await A.db.from("experiences").select("id, role").limit(1).single()).data;
  const { error } = await B.db.rpc("save_profile", { p_profile: payload(B.id, [exp({ id: aExp.id, role: "Hacked" })]) });
  assert.ok(error, "must fail: RLS hides A's row from B");
  const still = await admin.from("experiences").select("role").eq("id", aExp.id).single();
  assert.equal(still.data.role, aExp.role);
});

t("anon cannot call save_profile", async () => {
  const { error } = await anon.rpc("save_profile", { p_profile: payload(A.id, []) });
  assert.ok(error);
});
