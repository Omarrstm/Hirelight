// One-click connect and Disconnect: connect_extension_token replaces only the caller's oldest
// connect-created token, only when asked; extension_revoke_token is service_role only and
// revokes exactly one token.
// Needs migrations 0008 and 0009.   npm run test:security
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
const A = { email: `conn-a-${stamp}@example.com`, db: createClient(url, anonKey, opts) };
const B = { email: `conn-b-${stamp}@example.com`, db: createClient(url, anonKey, opts) };

const newToken = () => {
  const token = "hle_" + randomBytes(32).toString("base64url");
  return { token, hash: createHash("sha256").update(token).digest("hex"), prefix: token.slice(0, 8) };
};

async function connectAs(u, replace = false, name = "Chrome extension") {
  const t = newToken();
  const r = await u.db.rpc("connect_extension_token", { p_name: name, p_hash: t.hash, p_prefix: t.prefix, p_replace_oldest: replace });
  return { ...t, id: r.data, error: r.error };
}
async function manualAs(u, name) {
  const t = newToken();
  const r = await u.db.rpc("create_extension_token", { p_name: name, p_hash: t.hash, p_prefix: t.prefix });
  assert.ifError(r.error);
  return { ...t, id: r.data };
}
const active = async (u) => (await u.db.from("extension_tokens").select("id, name, source").is("revoked_at", null).order("created_at")).data;
const revokeAll = async (u) => {
  for (const { id } of await active(u)) await u.db.rpc("revoke_extension_token", { p_id: id });
};
const save = (hash) =>
  admin.rpc("extension_save_job", { p_token_hash: hash, p_title: "Dev", p_company: null, p_location: null, p_url: `https://x.example/${randomBytes(6).toString("hex")}`, p_post_text: null });

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    assert.ifError(error);
    u.id = data.user.id;
    assert.ifError((await u.db.auth.signInWithPassword({ email: u.email, password })).error);
  }
});

after(async () => {
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id);
});

test("connect creates a working 'connect' token for the caller; anon can't connect", async () => {
  const t = await connectAs(A);
  assert.ifError(t.error);
  const rows = await active(A);
  assert.deepEqual(rows.map((r) => r.source), ["connect"]);
  assert.equal((await save(t.hash)).data.status, "created");
  assert.ok((await anon.rpc("connect_extension_token", { p_name: "x", p_hash: newToken().hash, p_prefix: "hle_abcd", p_replace_oldest: false })).error);
});

test("at the limit: refused unless asked; then only the OLDEST connect token is replaced", async () => {
  await revokeAll(A);
  const m1 = await manualAs(A, "Manual 1");
  const c1 = await connectAs(A, false, "Connect 1");
  const m2 = await manualAs(A, "Manual 2");
  const c2 = await connectAs(A, false, "Connect 2");
  const c3 = await connectAs(A, false, "Connect 3");
  assert.equal((await active(A)).length, 5);

  const refused = await connectAs(A, false, "Too many");
  assert.match(refused.error?.message ?? "", /token_limit/);
  assert.equal((await active(A)).length, 5, "something was revoked without asking");

  const replaced = await connectAs(A, true, "Replacement");
  assert.ifError(replaced.error);
  const names = (await active(A)).map((r) => r.name);
  assert.deepEqual(names.sort(), ["Connect 2", "Connect 3", "Manual 1", "Manual 2", "Replacement"].sort());
  assert.equal((await save(c1.hash)).data.status, "invalid_token", "the replaced token still works");
  for (const t of [m1, m2, c2, c3, replaced]) assert.equal((await save(t.hash)).data.status, "created");
});

test("replace never touches manual tokens: all-manual at the limit stays refused", async () => {
  await revokeAll(B);
  for (let i = 0; i < 5; i++) await manualAs(B, `Manual ${i}`);
  const r = await connectAs(B, true);
  assert.match(r.error?.message ?? "", /token_limit/);
  assert.equal((await active(B)).length, 5);
  assert.ok((await active(B)).every((t) => t.source === "manual"));
});

test("replace only affects the caller", async () => {
  // B connecting (and replacing) never touches A's tokens
  const before = (await active(A)).map((r) => r.id).sort();
  await revokeAll(B);
  await connectAs(B);
  const after = (await active(A)).map((r) => r.id).sort();
  assert.deepEqual(after, before);
});

test("extension_revoke_token: service_role only, revokes exactly one token", async () => {
  await revokeAll(A);
  const keep = await connectAs(A, false, "Keep");
  const drop = await connectAs(A, false, "Drop");
  const bTok = await connectAs(B, true, "B");

  for (const [who, db] of [["anon", anon], ["A", A.db], ["B", B.db]]) {
    const r = await db.rpc("extension_revoke_token", { p_token_hash: drop.hash });
    assert.ok(r.error, `${who} could call extension_revoke_token`);
  }
  assert.equal((await save(drop.hash)).data.status, "created");

  const r = await admin.rpc("extension_revoke_token", { p_token_hash: drop.hash });
  assert.ifError(r.error);
  assert.equal(r.data, true);
  assert.equal((await save(drop.hash)).data.status, "invalid_token");
  assert.equal((await save(keep.hash)).data.status, "created", "another of A's tokens was revoked");
  assert.equal((await save(bTok.hash)).data.status, "created", "B's token was revoked");

  assert.equal((await admin.rpc("extension_revoke_token", { p_token_hash: drop.hash })).data, false, "revoked twice");
  assert.equal((await admin.rpc("extension_revoke_token", { p_token_hash: newToken().hash })).data, false);
  assert.equal((await admin.rpc("extension_revoke_token", { p_token_hash: "nope" })).data, false);
});

test("source can be read but not written by the owner", async () => {
  const t = await connectAs(B, true, "Src");
  const upd = await B.db.from("extension_tokens").update({ source: "manual" }).eq("id", t.id).select("id");
  assert.ok(upd.error || upd.data.length === 0, "B changed a token's source");
});
