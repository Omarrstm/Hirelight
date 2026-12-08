// Reminders: interview/follow-up columns, the bell's query, and the time zone on profiles,
// against the real database. User B must never see or change A's reminders.
// Needs migration 0007_reminders.sql.   npm run test:security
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
const A = { email: `rem-a-${stamp}@example.com`, db: createClient(url, anonKey, opts), jobs: {} };
const B = { email: `rem-b-${stamp}@example.com`, db: createClient(url, anonKey, opts), jobs: {} };

const COLS = "id, user_id, title, status, follow_up_on, interview_at, interview_dismissed_at";
const REMINDER_COLUMNS = "id, title, company, status, follow_up_on, interview_at, interview_dismissed_at";
const HOUR = 3_600_000;
const now = Date.now();
const today = new Date(now).toISOString().slice(0, 10); // UTC is fine here: seeded dates are days away from the edge
const day = (n) => new Date(now + n * 24 * HOUR).toISOString().slice(0, 10);
const inHours = (h) => new Date(now + h * HOUR).toISOString();
const adminRow = async (id) => (await admin.from("jobs").select(COLS).eq("id", id).single()).data;

/** Same query as loadReminders in src/lib/reminders/load.ts. */
function bellQuery(u) {
  const from = new Date(now).toISOString();
  const until = new Date(now + 48 * HOUR).toISOString();
  return u.db
    .from("jobs")
    .select(REMINDER_COLUMNS)
    .eq("user_id", u.id)
    .in("status", ["applied", "interview"])
    .or(`follow_up_on.lte."${today}",and(interview_at.gte."${from}",interview_at.lte."${until}",interview_dismissed_at.is.null)`)
    .limit(100);
}

before(async () => {
  for (const u of [A, B]) {
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    assert.ifError(error);
    u.id = data.user.id;
    assert.ifError((await u.db.auth.signInWithPassword({ email: u.email, password })).error);
  }
  // Each user gets the same mix; only some are due.
  const seed = (who) => [
    { key: "overdue", title: `${who} overdue`, status: "applied", follow_up_on: day(-3) },
    { key: "dueToday", title: `${who} today`, status: "applied", follow_up_on: today },
    { key: "later", title: `${who} later`, status: "applied", follow_up_on: day(5) },
    { key: "interviewSoon", title: `${who} interview`, status: "interview", interview_at: inHours(20) },
    { key: "interviewFar", title: `${who} far`, status: "interview", interview_at: inHours(72) },
    { key: "rejected", title: `${who} rejected`, status: "rejected", follow_up_on: day(-3), interview_at: inHours(20) },
  ];
  for (const [u, who] of [[A, "A"], [B, "B"]]) {
    const rows = seed(who);
    const { data, error } = await u.db
      .from("jobs")
      .insert(rows.map((r) => ({ user_id: u.id, ...Object.fromEntries(Object.entries(r).filter(([k]) => k !== "key")) })))
      .select(COLS);
    assert.ifError(error);
    for (const r of rows) u.jobs[r.key] = data.find((d) => d.title === r.title);
  }
});

after(async () => {
  for (const u of [A, B]) if (u.id) await admin.auth.admin.deleteUser(u.id); // cascades to jobs and profiles
});

// ---------- isolation ----------
test("the bell query returns only the caller's own due reminders", async () => {
  for (const me of [A, B]) {
    const { data, error } = await bellQuery(me);
    assert.ifError(error);
    assert.deepEqual(data.map((j) => j.id).sort(), [me.jobs.overdue.id, me.jobs.dueToday.id, me.jobs.interviewSoon.id].sort());
  }
});

test("B can't read A's reminders, even by asking for A's user_id or job ids", async () => {
  const ids = Object.values(A.jobs).map((j) => j.id);
  const byUser = await bellQuery({ ...B, id: A.id });
  assert.ifError(byUser.error);
  assert.equal(byUser.data.length, 0);
  const byId = await B.db.from("jobs").select(COLS).in("id", ids);
  assert.ifError(byId.error);
  assert.equal(byId.data.length, 0);
  const unfiltered = await B.db.from("jobs").select(COLS).not("follow_up_on", "is", null);
  assert.ifError(unfiltered.error);
  assert.deepEqual(unfiltered.data.filter((j) => j.user_id !== B.id), [], "saw another user's follow-up");
});

test("B can't complete, snooze, dismiss or set A's reminders", async () => {
  const target = A.jobs.overdue;
  const soon = A.jobs.interviewSoon;
  const before = [await adminRow(target.id), await adminRow(soon.id)];
  for (const [id, values] of [
    [target.id, { follow_up_on: null }],
    [target.id, { follow_up_on: day(3) }],
    [soon.id, { interview_dismissed_at: new Date().toISOString() }],
    [soon.id, { interview_at: inHours(100) }],
  ]) {
    const r = await B.db.from("jobs").update(values).eq("id", id).select();
    assert.ok(!r.data?.length, `B changed A's job with ${JSON.stringify(values)}`);
  }
  assert.deepEqual([await adminRow(target.id), await adminRow(soon.id)], before, "A's reminders changed");
});

test("A can complete and snooze their own follow-up", async () => {
  const id = A.jobs.later.id;
  const snoozed = await A.db.from("jobs").update({ follow_up_on: day(3) }).eq("id", id).select(COLS).single();
  assert.ifError(snoozed.error);
  assert.equal(snoozed.data.follow_up_on, day(3));
  const done = await A.db.from("jobs").update({ follow_up_on: null }).eq("id", id).select(COLS).single();
  assert.ifError(done.error);
  assert.equal(done.data.follow_up_on, null);
});

// ---------- dismissed interviews ----------
test("a dismissed interview leaves the bell, and comes back when its time changes", async () => {
  const id = B.jobs.interviewSoon.id;
  const dismissed = await B.db.from("jobs").update({ interview_dismissed_at: new Date().toISOString() }).eq("id", id).select(COLS).single();
  assert.ifError(dismissed.error);
  assert.ok(!(await bellQuery(B)).data.some((j) => j.id === id), "dismissed interview still in the bell");

  // Editing something else keeps it dismissed
  const renamed = await B.db.from("jobs").update({ title: "B interview (renamed)" }).eq("id", id).select(COLS).single();
  assert.ifError(renamed.error);
  assert.ok(renamed.data.interview_dismissed_at, "a title edit shouldn't bring the reminder back");

  // A new time clears the dismissal (trigger)
  const moved = await B.db.from("jobs").update({ interview_at: inHours(30) }).eq("id", id).select(COLS).single();
  assert.ifError(moved.error);
  assert.equal(moved.data.interview_dismissed_at, null);
  assert.ok((await bellQuery(B)).data.some((j) => j.id === id), "rescheduled interview should be back in the bell");
});

// ---------- constraints ----------
test("reminder dates outside 2000–2100 are rejected by the database", async () => {
  const id = A.jobs.dueToday.id;
  for (const bad of [{ follow_up_on: "1999-12-31" }, { follow_up_on: "2101-01-01" }, { interview_at: "1999-12-31T23:00:00Z" }, { interview_at: "2101-01-01T00:00:00Z" }]) {
    const r = await A.db.from("jobs").update(bad).eq("id", id).select();
    assert.ok(r.error, `should reject ${JSON.stringify(bad)}`);
  }
});

// ---------- time zone on profiles ----------
test("each user sets only their own time zone", async () => {
  const mine = await A.db.from("profiles").update({ timezone: "Asia/Beirut" }).eq("user_id", A.id).select("timezone");
  assert.ifError(mine.error);
  assert.deepEqual(mine.data, [{ timezone: "Asia/Beirut" }]);

  const theirs = await B.db.from("profiles").update({ timezone: "UTC" }).eq("user_id", A.id).select();
  assert.ok(!theirs.data?.length, "B changed A's time zone");
  const read = await B.db.from("profiles").select("timezone").eq("user_id", A.id);
  assert.equal(read.data?.length ?? 0, 0, "B read A's time zone");

  const stored = await admin.from("profiles").select("timezone").eq("user_id", A.id).single();
  assert.equal(stored.data.timezone, "Asia/Beirut");

  const tooLong = await A.db.from("profiles").update({ timezone: "x".repeat(65) }).eq("user_id", A.id).select();
  assert.ok(tooLong.error, "a 65-char time zone should be rejected");
});
