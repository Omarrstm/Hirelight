// Extension tokens and extension_save_job: tokens are per user, hashed, revocable; saves
// land only in the token owner's tracker; the hourly limit and duplicate check hold.
// Needs migration 0008_extension.sql.   npm run test:security
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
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
const A = { email: `ext-a-${stamp}@example.com`, db: createClient(url, anonKey, opts) };
const B = { email: `ext-b-${stamp}@example.com`, db: createClient(url, anonKey, opts) };

// same as src/lib/extension/token.ts
const newToken = () => {
  const token = "hle_" + randomBytes(32).toString("base64url");
  return { token, hash: createHash("sha256").update(token).digest("hex"), prefix: token.slice(0, 8) };
};

/**
 * Create a token as `u` (through the RPC, like the settings page). Unless `keep`, first revokes
 * u's other tokens so the tests stay under the 5-active-token limit.
 */
async function makeToken(u, name = "Laptop", { keep = false } = {}) {
  if (!keep) {
    const active = (await u.db.from("extension_tokens").select("id").is("revoked_at", null)).data ?? [];
    for (const { id } of active) await u.db.rpc("revoke_extension_token", { p_id: id });
  }
  const t = newToken();
  const { data, error } = await u.db.rpc("create_extension_token", { p_name: name, p_hash: t.hash, p_prefix: t.prefix });
  assert.ifError(error);
  return { ...t, id: data };
}

/** What POST /api/extension/jobs does after validating: call the function as service_role. */
const save = (hash, job = {}) =>
  admin.rpc("extension_save_job", {
    p_token_hash: hash,
    p_title: job.title ?? "Frontend Engineer",
    p_company: job.company ?? "Acme",
    p_location: job.location ?? "Istanbul",
    p_url: job.url ?? `https://acme.example/jobs/${randomBytes(6).toString("hex")}`,
    p_post_text: job.post_text ?? "Build things.",
  });

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    assert.ifError(error);
    u.id = data.user.id;
    assert.ifError((await u.db.auth.signInWithPassword({ email: u.email, password })).error);
  }
});

after(async () => {
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id); // cascades tokens, jobs, log
});

// ---------- who can call what ----------

test("only service_role can run extension_save_job", async () => {
  const t = await makeToken(A);
  for (const [who, db] of [["anon", anon], ["A", A.db], ["B", B.db]]) {
    const r = await db.rpc("extension_save_job", {
      p_token_hash: t.hash, p_title: "x", p_company: null, p_location: null, p_url: "https://x.example/1", p_post_text: null,
    });
    assert.ok(r.error, `${who} could call extension_save_job`);
  }
  const jobs = await admin.from("jobs").select("id").eq("user_id", A.id).eq("url", "https://x.example/1");
  assert.equal(jobs.data.length, 0);
});

test("anon can't create or revoke tokens", async () => {
  const t = newToken();
  assert.ok((await anon.rpc("create_extension_token", { p_name: "x", p_hash: t.hash, p_prefix: t.prefix })).error);
  assert.ok((await anon.rpc("revoke_extension_token", { p_id: "11111111-1111-4111-8111-111111111111" })).error);
});

test("token rows: owners read their own (never the hash) and can't write them directly", async () => {
  const t = await makeToken(A, "Read test");

  const listed = await A.db.from("extension_tokens").select("id, name, prefix, created_at, last_used_at, revoked_at").eq("id", t.id);
  assert.ifError(listed.error);
  assert.equal(listed.data.length, 1);
  assert.equal(listed.data[0].prefix, t.prefix);

  const hash = await A.db.from("extension_tokens").select("token_hash").eq("id", t.id);
  assert.ok(hash.error, "A could read token_hash");
  const star = await A.db.from("extension_tokens").select("*").eq("id", t.id);
  assert.ok(star.error, "select * exposed token_hash");

  const theirs = await B.db.from("extension_tokens").select("id, name").eq("id", t.id);
  assert.deepEqual(theirs.data ?? [], [], "B can see A's token");

  const ins = await A.db.from("extension_tokens").insert({ user_id: A.id, name: "x", token_hash: newToken().hash, prefix: "hle_abcd" });
  assert.ok(ins.error, "A inserted a token row directly");
  const upd = await A.db.from("extension_tokens").update({ revoked_at: null, last_used_at: null }).eq("id", t.id).select("id");
  assert.ok(upd.error || upd.data.length === 0, "A updated a token row directly");
  const del = await A.db.from("extension_tokens").delete().eq("id", t.id).select("id");
  assert.ok(del.error || del.data.length === 0, "A deleted a token row directly");
});

test("the database rejects bad token names, hashes and prefixes", async () => {
  const t = newToken();
  for (const args of [
    { p_name: "   ", p_hash: t.hash, p_prefix: t.prefix },
    { p_name: "x".repeat(61), p_hash: t.hash, p_prefix: t.prefix },
    { p_name: "ok", p_hash: t.token, p_prefix: t.prefix }, // the plain token instead of its hash
    { p_name: "ok", p_hash: t.hash, p_prefix: "hle_toolong" },
  ]) {
    assert.ok((await B.db.rpc("create_extension_token", args)).error, `accepted ${JSON.stringify(args)}`);
  }
});

// ---------- saving ----------

test("a save lands in the token owner's tracker only, as Saved, and updates last_used_at", async () => {
  const t = await makeToken(A, "Save test");
  const r = await save(t.hash, { title: "  Backend Engineer ", url: "https://acme.example/jobs/owner-check" });
  assert.ifError(r.error);
  assert.equal(r.data.status, "created");

  const mine = await A.db.from("jobs").select("id, title, company, location, url, status").eq("id", r.data.job_id).maybeSingle();
  assert.deepEqual(mine.data, {
    id: r.data.job_id, title: "Backend Engineer", company: "Acme", location: "Istanbul", url: "https://acme.example/jobs/owner-check", status: "saved",
  });
  const theirs = await B.db.from("jobs").select("id").eq("id", r.data.job_id);
  assert.deepEqual(theirs.data, [], "B can see a job saved with A's token");

  const used = await A.db.from("extension_tokens").select("last_used_at").eq("id", t.id).single();
  assert.ok(used.data.last_used_at, "last_used_at not set");
});

test("unknown, malformed and revoked tokens are refused", async () => {
  assert.equal((await save(newToken().hash)).data.status, "invalid_token");
  assert.equal((await save("not-a-hash")).data.status, "invalid_token");
  assert.equal((await save(null)).data.status, "invalid_token");

  const t = await makeToken(A, "Revoke test");
  assert.equal((await save(t.hash)).data.status, "created");

  // B can't revoke A's token
  const bRevoke = await B.db.rpc("revoke_extension_token", { p_id: t.id });
  assert.ifError(bRevoke.error);
  assert.equal(bRevoke.data, false);
  assert.equal((await save(t.hash)).data.status, "created", "B's revoke affected A's token");

  const aRevoke = await A.db.rpc("revoke_extension_token", { p_id: t.id });
  assert.equal(aRevoke.data, true);
  assert.equal((await save(t.hash)).data.status, "invalid_token", "a revoked token still saves");
  assert.equal((await A.db.rpc("revoke_extension_token", { p_id: t.id })).data, false, "revoked twice");
});

test("the same link twice gives the existing job; the same link for another user is separate", async () => {
  const ta = await makeToken(A, "Dup A");
  const tb = await makeToken(B, "Dup B");
  assert.ok(tb.id);
  const link = `https://www.linkedin.com/jobs/view/${Date.now()}/`;
  const first = await save(ta.hash, { url: link });
  assert.equal(first.data.status, "created");
  const again = await save(ta.hash, { url: link, title: "Different title" });
  assert.deepEqual(again.data, { status: "duplicate", job_id: first.data.job_id });
  const count = await admin.from("jobs").select("id").eq("user_id", A.id).eq("url", link);
  assert.equal(count.data.length, 1);

  const other = await save(tb.hash, { url: link });
  assert.equal(other.data.status, "created");
  assert.notEqual(other.data.job_id, first.data.job_id);

  // the app's own insert can't create a second job with the same link either
  const direct = await A.db.from("jobs").insert({ user_id: A.id, title: "Copy", url: link });
  assert.equal(direct.error?.code, "23505");
});

test("the database enforces the field limits too", async () => {
  const t = await makeToken(B, "Limits");
  for (const job of [{ title: "   " }, { title: "x".repeat(201) }, { location: "x".repeat(201) }, { url: "javascript:alert(1)" }, { post_text: "x".repeat(20_001) }]) {
    const r = await save(t.hash, job);
    assert.ok(r.error, `accepted ${JSON.stringify(job).slice(0, 60)}`);
  }
});

test("the hourly limit is per user and can't be cleared by the client", async () => {
  const limit = Number((await admin.from("app_config").select("value").eq("key", "extension_hourly_limit").single()).data.value);
  assert.ok(limit >= 1);
  const tb = await makeToken(B, "Rate B");
  const used = (await admin.from("extension_log").select("id").eq("user_id", B.id)).data.length;
  const fill = Array.from({ length: Math.max(0, limit - used - 1) }, () => ({ user_id: B.id }));
  if (fill.length) assert.ifError((await admin.from("extension_log").insert(fill)).error);

  assert.equal((await save(tb.hash)).data.status, "created", "the last allowed save was refused");
  assert.equal((await save(tb.hash)).data.status, "rate_limited", "B saved past the hourly limit");

  // B can't read or clear the log
  const read = await B.db.from("extension_log").select("id");
  assert.ok(read.error || read.data.length === 0);
  const del = await B.db.from("extension_log").delete().eq("user_id", B.id).select("id");
  assert.ok(del.error || (del.data ?? []).length === 0, "B cleared their log");
  assert.equal((await save(tb.hash)).data.status, "rate_limited");

  // A is unaffected
  const ta = await makeToken(A, "Rate A");
  assert.equal((await save(ta.hash)).data.status, "created");
});

test("parallel saves can't overshoot the limit", async () => {
  const limit = Number((await admin.from("app_config").select("value").eq("key", "extension_hourly_limit").single()).data.value);
  const ta = await makeToken(A, "Parallel");
  const used = (await admin.from("extension_log").select("id").eq("user_id", A.id).gt("created_at", new Date(Date.now() - 3_600_000).toISOString())).data.length;
  const left = limit - used;
  const results = await Promise.all(Array.from({ length: left + 5 }, () => save(ta.hash)));
  for (const r of results) assert.ifError(r.error);
  assert.equal(results.filter((r) => r.data.status === "created").length, left);
  assert.equal(results.filter((r) => r.data.status === "rate_limited").length, 5);
});

test("at most 5 active tokens per user; revoking one frees a slot", async () => {
  const max = Number((await admin.from("app_config").select("value").eq("key", "extension_max_tokens").single()).data.value);
  // the first call revokes everything B has; then fill up
  const made = [await makeToken(B, "Slot 0")];
  for (let i = 1; i < max; i++) made.push(await makeToken(B, `Slot ${i}`, { keep: true }));

  const over = newToken();
  const r = await B.db.rpc("create_extension_token", { p_name: "One too many", p_hash: over.hash, p_prefix: over.prefix });
  assert.ok(r.error, "created more than the maximum");
  assert.match(r.error.message, /token_limit/);

  await B.db.rpc("revoke_extension_token", { p_id: made[0].id });
  await makeToken(B, "Fits again", { keep: true });

  // A's count is separate
  await makeToken(A, "A still can", { keep: true });
});
