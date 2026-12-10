# Hirelight

An AI job-application helper: upload a CV, match it against a job post, approve reworded
bullets, write cover letters in English, Turkish or Arabic, and export a tailored CV and
letters as PDF. Next.js 16 (App Router), Supabase (Auth, Postgres with RLS, Storage) and Claude.

## Local development (Windows)

```powershell
npm.cmd install          # also downloads Chrome for Testing (used for PDF export and its tests)
copy .env.example .env.local   # then fill in the values
npm.cmd run dev
```

| Command | What it runs |
|---|---|
| `npm.cmd test` | Offline unit tests (vitest), including PDF rendering with the local Chrome |
| `npm.cmd run test:security` | RLS / permission tests against the Supabase project in `.env.local` |
| `npm.cmd run test:ai` | Live Claude calls (costs money) |
| `npm.cmd run test:extension` | Browser extension tests (run `npm.cmd install` in `extension/` first) |

Migrations live in `supabase/migrations` and are applied with `npx.cmd supabase db push --remote`.

## PDF export

`/api/export/cv` and `/api/export/letter` render server-side with headless Chromium
(`puppeteer-core` + `@sparticuz/chromium` on Vercel; locally the Chrome downloaded by the
`puppeteer` dev dependency, or `CHROME_PATH`). Chromium shapes Arabic with HarfBuzz and applies
the Unicode bidi algorithm; Latin runs inside Arabic text are isolated with the same rule as the
letter page (`src/lib/letter/bidi.ts`). Fonts (Inter, Noto Sans Arabic, OFL) are embedded from
`src/lib/export/fonts`. Exports never call the AI, and each user has an hourly limit
(`app_config.export_hourly_limit`, default 30).

`@sparticuz/chromium` and `puppeteer-core` must target the same Chromium major. They're pinned
(153.0.0 / 25.11.0 = Chrome 153); upgrade them together.

## Reminders

Follow-up and interview reminders (no AI), in-app only for now (migration `0007_reminders.sql`).

- **Dates.** `jobs.follow_up_on` is a calendar `date`. `jobs.interview_at` is a `timestamptz`,
  stored in UTC and always shown in the user's time zone. `profiles.timezone` holds the
  browser's IANA zone (for example `Asia/Beirut`). The header saves it whenever it changes;
  until then, times are shown in UTC. All the date maths is in `src/lib/reminders/time.ts`
  (Intl only, no extra library).
- **Moving a card.** Moving a card to **Applied** suggests a follow-up 7 days ahead, which the
  user can change or skip. Moving it to **Interview** asks for the date and time. Both fields
  can also be edited or cleared in the job panel.
- **Cards.** Interview cards with a time show "Interview · Tue 14:00". Applied and Interview
  cards with a follow-up date show "Follow up in N days", "Follow up tomorrow",
  "Follow up today" or "Overdue", counted in calendar days in the user's zone.
- **The bell.** The header bell lists follow-ups that are due or overdue, plus interviews in
  the next 48 hours. It only covers jobs in Applied or Interview. **Done** clears a follow-up,
  or hides an interview until its time changes (`interview_dismissed_at`, reset by a trigger).
  **Snooze** sets the follow-up to today + 3 days.

## Browser extension: "Save to Hirelight"

A Chrome extension (Manifest V3, TypeScript, no AI) in `extension/`, built separately from the
app. On the job page the user is viewing, one click reads the title, company, location, link
and description, shows them for editing, and saves the job to the tracker's **Saved** column.

- **Reading pages.** Nothing runs until the user clicks the toolbar icon. The click grants
  `activeTab` (access to that one tab), and the popup injects `extract.js` once with
  `chrome.scripting`. There's no background worker, no crawling, and no requests to LinkedIn.
  Field sources, in order: LinkedIn's own layout (job view, search/collections detail pane,
  public page), then schema.org `JobPosting` JSON-LD (most job boards), then the page itself
  (`h1`/`og:title`, `og:site_name`, the main content). Text the user selected on the page
  always wins for the description.
- **Permissions.** Only `activeTab`, `scripting` and `storage` (for the token). There are no host
  permissions: the API is reached through CORS.
- **Auth.** The extension holds a personal token (`hle_…`, 256 random bits). Only its SHA-256
  is stored (`extension_tokens`), with name, prefix, source, created and last-used dates. Users
  can have up to 5 active tokens and revoke any of them in Settings.
- **One-click connect** (migration `0009_extension_connect.sql`). The handshake is described
  in `src/lib/extension/connect-protocol.ts`.
  1. **Connect to Hirelight** in the popup asks the extension's service worker to make a
     nonce and open `/connect-extension?ext=<id>&nonce=<nonce>`.
  2. The page requires login (it returns there after login via `?next=`). It only works for
     extension IDs in `EXTENSION_ORIGINS`, and asks "Allow Save to Hirelight to add jobs to
     your tracker?"
  3. **Allow** creates a `connect` token and hands it over with
     `chrome.runtime.sendMessage`. The extension accepts it only from that page's origin
     and path, in the tab it opened, with the unexpired nonce, and only once.
  4. If the extension doesn't accept, the page revokes the token straight away.
     **Cancel** creates nothing.
  5. At 5 tokens, the page offers **Replace & connect**, which revokes only the oldest
     `connect` token and only after that click, or **Manage in Settings**.
- **The manifest's `externally_connectable`** lists only the connect page on the server the
  build talks to. A prod build allows only the production URL, a dev build only localhost.
- **Disconnect** in the popup calls `DELETE /api/extension/token`, which revokes exactly that
  token (`extension_revoke_token`, service_role only), then forgets the token locally.
- **Fallback.** Pasting a token from Settings still works, under **Advanced** in the popup.
- **API.** `POST /api/extension/jobs` with `Authorization: Bearer hle_…`. It refuses origins not
  in `EXTENSION_ORIGINS` (403), checks the token's shape (401), caps the body (413) and
  validates the fields with zod (400). Then it calls `extension_save_job`, a service_role-only
  function (migration `0008_extension.sql`). That function looks up the token's owner, checks
  the hourly limit (`app_config.extension_hourly_limit`, default 60, giving 429), finds
  duplicates by normalized link (200 `duplicate` with a link to the existing job), and inserts
  the job for the owner. No user id ever comes from the request.
- **Links.** `jobs.url` is stored normalized (`src/lib/jobs/normalize-url.ts`, shared with the
  extension). LinkedIn search pages become `/jobs/view/<id>/`, tracking parameters are dropped,
  and a unique index makes "one job per link" race-safe. The job panel shows and edits the
  link and the location.

### Build and load it in Chrome (unpacked)
```powershell
cd extension
npm.cmd install
npm.cmd run build:dev     # talks to http://localhost:3000   (npm.cmd run build -> production)
```
1. Open `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked**,
   and pick the `extension\dist` folder.
2. The ID shown should be `keangmekinmohnkncijadngolelcmkkm`. It's fixed by the public key in
   `extension/manifest.json`. Put `EXTENSION_ORIGINS=chrome-extension://keangmekinmohnkncijadngolelcmkkm`
   in `.env.local`, and restart `npm.cmd run dev`.
3. Pin the extension (puzzle icon → pin), click its icon, then click **Connect to Hirelight**.
   In the tab that opens, log in if asked and click **Allow**.
4. Open a LinkedIn job, click the Hirelight icon, check the fields and click **Save to tracker**.
5. After changing extension code, run the build again and click the reload icon on the
   extension's card in `chrome://extensions`.

`HIRELIGHT_URL=https://… npm.cmd run build` builds against any other server, for example a
preview deployment. Plain `http` is allowed only for localhost.

**Signing key.** `extension/key.pem` is the extension's private key (git-ignored). Keep a backup.
It's what keeps the extension ID stable. If it's lost, `npm.cmd run make-key` makes a new one,
and the ID and `EXTENSION_ORIGINS` change.

**Chrome Web Store (later).** This needs the one-time $5 developer registration, a privacy
policy page, screenshots and a short reason for each permission:
- `activeTab` + `scripting`: read the job page you're on when you click.
- `storage`: keep your token.

Upload a zip of `dist/` built with `npm.cmd run build`. The Web Store doesn't accept a `key`
field in an uploaded manifest, so remove it from the zipped `manifest.json`. Then check the
store's extension ID and add `chrome-extension://<store id>` to `EXTENSION_ORIGINS` (keep the
unpacked ID too, for development).

### Planned: daily email digest (phase 2, not built)
Optional and off by default: one digest a day for users who opt in. Not started until there's
an email provider account.
- **Provider:** Brevo free plan (300 emails a day). It can send from one verified address
  without a custom domain. Resend (100 a day) is the better choice once Hirelight has its own
  domain: it needs a verified domain, and `*.vercel.app` can't be verified.
- **Migration `0010`** (`0008` and `0009` are the browser extension):
  - `profiles.email_reminders boolean default false`
  - a `reminder_email_log (user_id, sent_on)` table with a unique key, so a retried run can't
    send twice
  - a `due_reminder_digest(p_now)` function, `security definer`, that only `service_role` can
    run. It returns opted-in users with due follow-ups or interviews in the next 48 hours, each
    using their own "today".
- **Cron route:** `GET /api/cron/reminders` checks `Authorization: Bearer $CRON_SECRET` with a
  constant-time comparison and returns 401 otherwise. It sends through Brevo's REST API with
  `fetch`.
- **Schedule:** `vercel.json` gets `"crons": [{ "path": "/api/cron/reminders", "schedule": "0 6 * * *" }]`.
  Hobby allows one run a day, and it lands somewhere within that hour.
- **New env vars:** `CRON_SECRET`, `BREVO_API_KEY`, `REMINDER_FROM_EMAIL`.
- **Settings:** an on/off toggle on the Profile page.
- **Tests:** the digest only returns due, opted-in rows; `anon` and `authenticated` can't run
  it; the route returns 401 with no secret, the wrong secret, or POST.

## Deploying to Vercel

Production: **https://hirelight-lilac.vercel.app** (team slug `omar`).
Supabase runs in Ireland (eu-west-1), so `vercel.json` pins functions to Dublin (`dub1`),
next to the database. It also gives the export functions 2 GB memory and 30 s.

### 1. Vercel project
Import the GitHub repo (framework: Next.js). Region and function limits come from `vercel.json`.

### 2. Environment variables (Settings → Environment Variables)

| Name | Environments | Value / notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Production, Preview | from Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Production, Preview | public by design; RLS protects the data |
| `SUPABASE_SERVICE_ROLE_KEY` | Production, Preview | **mark Sensitive** (bypasses RLS) |
| `ANTHROPIC_API_KEY` | Production, Preview | **mark Sensitive** |
| `EXTENSION_ORIGINS` | Production, Preview | `chrome-extension://keangmekinmohnkncijadngolelcmkkm` (comma-separate more IDs) |
| `NEXT_PUBLIC_SITE_URL` | **Production only** | `https://hirelight-lilac.vercel.app`, no trailing slash. Previews then use their own URL |

`NEXT_PUBLIC_*` values are baked in at build time: after adding or changing one, redeploy.

Never set `AI_MOCK`. Builds and servers refuse to start with `AI_MOCK=1` in production or in
any Vercel deployment (`VERCEL_ENV` production/preview); see `src/lib/ai/mock-guard.ts`.
Sensitive variables can't be added to the Development environment; local dev uses `.env.local`.

### 3. Supabase Auth URLs (Authentication → URL Configuration)
- **Site URL:** `https://hirelight-lilac.vercel.app`
- **Redirect URLs:**
  - `https://hirelight-lilac.vercel.app/auth/callback**`
  - `https://hirelight-*-omar.vercel.app/**` (preview deployments, e.g. `hirelight-git-<branch>-omar.vercel.app`)
  - `http://localhost:3000/auth/callback**`

  The trailing `**` matters: the password-reset email links to
  `/auth/callback?next=/reset-password`, and Supabase matches the whole URL, query included. A
  redirect that isn't allowed is silently replaced by the Site URL, and the reset link then
  lands on the home page instead of the reset form.

If a preview URL shows a different team suffix than `-omar`, use that suffix in the wildcard.

The Google OAuth client's redirect URI is Supabase's own callback, so it doesn't change.

### 4. Database
Push any pending migrations (`npx.cmd supabase db push --remote`) before deploying.
Check with `npx.cmd supabase migration list --remote`: every local migration should have a remote match.

### 5. Smoke test after deploying
1. Sign up with email, confirm, sign in. Sign in with Google: you land on the Vercel domain, not localhost.
2. Upload a CV, analyse a job, approve a bullet, then **Export tailored CV** (A4 and Letter).
3. Write an Arabic letter and **Download PDF**. Check the text reads right to left and copies out in order.
4. Signed out, open `/api/export/cv?jobId=<a real id>`: you get 401. Signed in as another user: 404.
5. The build log shows no AI_MOCK error, and `/api/cv/parse` makes real Claude calls.
6. Move a job to Applied: the follow-up dialog suggests a date 7 days ahead. Set it to today: the
   card says "Follow up today" and the bell shows 1. **Snooze** moves it 3 days ahead.
