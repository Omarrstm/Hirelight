// Proves the AI-usage functions are NOT callable by app users.
// Run against a real Supabase project (after `supabase db push`):
//   npm run test:security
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
const user = createClient(url, anonKey, opts); // becomes the signed-in test user

const email = `rls-test-${Date.now()}@example.com`;
const password = "Test-password-123!";
let userId;

// Postgres "insufficient_privilege"; PostgREST also words it "permission denied for function".
const DENIED = (error) =>
  assert.ok(
    error && (error.code === "42501" || /permission denied/i.test(error.message)),
    `expected permission denied, got: ${JSON.stringify(error)}`,
  );

before(async () => {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  assert.ifError(error);
  userId = data.user.id;
  const { error: signInError } = await user.auth.signInWithPassword({ email, password });
  assert.ifError(signInError);
});

after(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId); // cascades to usage rows
});

test("authenticated user cannot call reserve_ai_usage", async () => {
  const { data, error } = await user.rpc("reserve_ai_usage", {
    p_user_id: userId,
    p_estimate_cents: 1,
  });
  DENIED(error);
  assert.equal(data, null);
});

test("authenticated user cannot call settle_ai_usage", async () => {
  const { error } = await user.rpc("settle_ai_usage", {
    p_user_id: userId,
    p_reservation_id: "00000000-0000-0000-0000-000000000000",
    p_actual_cents: 0,
  });
  DENIED(error);
});

test("anon cannot call either function", async () => {
  DENIED(
    (await anon.rpc("reserve_ai_usage", { p_user_id: userId, p_estimate_cents: 1 })).error,
  );
  DENIED(
    (
      await anon.rpc("settle_ai_usage", {
        p_user_id: userId,
        p_reservation_id: "00000000-0000-0000-0000-000000000000",
        p_actual_cents: 0,
      })
    ).error,
  );
});

test("user cannot write ai_usage or read app_config directly", async () => {
  const month = new Date().toISOString().slice(0, 8) + "01";
  const ins = await user.from("ai_usage").insert({ user_id: userId, month, cost_cents: 0 });
  assert.ok(ins.error, "direct insert into ai_usage must fail");
  const cfg = await user.from("app_config").select("*");
  assert.ok(cfg.error || cfg.data.length === 0, "app_config must not be readable");
});

test("service_role can reserve and settle; user can read only their own usage", async () => {
  const { data: resId, error } = await admin.rpc("reserve_ai_usage", {
    p_user_id: userId,
    p_estimate_cents: 5,
  });
  assert.ifError(error);
  assert.ok(resId, "reservation id returned");

  const own = await user.from("ai_usage").select("cost_cents");
  assert.ifError(own.error);
  assert.equal(own.data.length, 1);
  assert.equal(Number(own.data[0].cost_cents), 5);

  const settled = await admin.rpc("settle_ai_usage", {
    p_user_id: userId,
    p_reservation_id: resId,
    p_actual_cents: 2,
  });
  assert.ifError(settled.error);
  assert.equal(Number(settled.data), 2);
});

test("cap is enforced from the DB limit, including against parallel requests", async () => {
  const { data: cfg } = await admin
    .from("app_config")
    .select("value")
    .eq("key", "ai_monthly_limit_cents")
    .single();
  const limit = Number(cfg.value);
  // 2 cents already used. Fire 10 parallel reservations of (limit/2) each.
  const est = limit / 2;
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      admin.rpc("reserve_ai_usage", { p_user_id: userId, p_estimate_cents: est }),
    ),
  );
  const granted = results.filter((r) => r.data).length;
  const { data: row } = await admin
    .from("ai_usage")
    .select("cost_cents")
    .eq("user_id", userId)
    .single();
  assert.ok(Number(row.cost_cents) <= limit, `usage ${row.cost_cents} exceeded limit ${limit}`);
  assert.ok(granted < 10, "some parallel reservations must be refused");
});
