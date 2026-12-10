# Hirelight

Hirelight helps you apply for jobs with your real experience. Upload your CV, paste a job post, and get a match score, reworded bullets and a cover letter in English, Turkish or Arabic. Every word the AI writes is checked against your own profile before you see it.

**Live:** https://hirelight-lilac.vercel.app

## Screenshots

![Profile page with CV upload and the editable profile form](docs/screenshots/profile-light.png)
*Profile: drop in a PDF or Word CV, then check and edit what was read from it.*

![Experience timeline on the profile page](docs/screenshots/profile-experience-light.png)
*Each role keeps its own bullets and dates. These are the only facts the AI is allowed to use.*

![Job match result with a 74% score, matched skills and gaps](docs/screenshots/match-analysis.png)
*Job match: a score, the skills you have, and the gaps. Gaps are shown, never written into your CV.*

![English cover letter with tone options](docs/screenshots/cover-letter-en.png)
*Cover letter in English. Every name and number in it comes from the profile.*

![Arabic cover letter, right to left with Latin names inside](docs/screenshots/cover-letter-ar.png)
*The same letter in Arabic. Latin names and numbers stay in order inside right-to-left text.*

![Kanban tracker with Saved, Applied, Interview, Offer and Rejected columns](docs/screenshots/tracker-dark.png)
*Tracker: drag jobs between columns. Follow-up and interview reminders live on the cards.*

![Chrome extension popup reading a LinkedIn job](docs/screenshots/extension.png)
*The Chrome extension reads the job you're looking at and saves it to the tracker in one click.*

## Features

- **CV upload to editable profile.** Upload a PDF or .docx (up to 5 MB). Claude reads it into name, headline, roles, bullets, skills and languages. You review the result in a form before anything is saved. Scanned PDFs with no text layer are refused with a clear message instead of being guessed at.
- **Job match and tailored bullets.** Paste a job post or pick one from the tracker. You get a 0 to 100 score, matched skills, missing skills, and up to 6 of your bullets reworded for that job. You approve each bullet with "Use this", or edit it first.
- **Cover letters in EN, TR and AR.** Three tones: formal, warm, direct. One letter per job, language and tone, so writing it again replaces the old one. Arabic is laid out right to left with Latin names isolated so they don't scramble.
- **Tracker with reminders.** Five columns: Saved, Applied, Interview, Offer, Rejected. Moving a card to Applied suggests a follow-up 7 days ahead. Moving it to Interview asks for a date and time. The header bell lists due follow-ups and interviews in the next 48 hours, in your own time zone. Done and Snooze (3 days) work from the bell.
- **PDF export.** A tailored CV (A4 or Letter) and cover letters, rendered server-side with headless Chromium. The CV uses only your profile plus the bullets you approved for that job. Exports never call the AI. Each user can export 30 times an hour.
- **Chrome extension.** "Save to Hirelight" reads the title, company, location, link and description from LinkedIn and most job boards, lets you edit them, and saves the job to your Saved column. Duplicate links are detected.

## How the AI never invents experience

This was the rule I cared about most. A job tool that adds a skill you don't have, or rounds "3 engineers" up to "a team of 10", can cost someone a job offer. So I don't trust the prompt alone. Every Claude reply goes through a checker written in plain TypeScript that runs before the user sees anything. It is pure and deterministic, so it is easy to test.

### 1. CV reading: every string must be in the file

`src/lib/cv/grounding.ts`

Claude is asked to copy, not to improve. Then the code checks that every field it returned (name, headline, each role, company, date, bullet, skill, language) appears in the text extracted from the file.

- The match is whole-word and case-sensitive. "Java" is not grounded by "JavaScript", and a "fixed" capital letter counts as a change.
- Only layout differences are forgiven: whitespace, line wraps, hyphenated line breaks, curly quotes, dash glyphs and bullet symbols.
- A role is kept only if both its title and its company are found. If either is missing, its bullets are dropped too.
- A date that isn't in the file is left blank. Dates are parsed in code (`src/lib/cv/dates.ts`), never by the model.
- If more than half of the checked items fail, the whole parse is treated as failed and the user is asked to try again.

The user sees what was dropped and can add it back by hand. That is their choice, not the model's.

### 2. Tailored bullets: only facts from the same role

`src/lib/match/verify.ts`, `src/lib/truth/terms.ts`

A reworded bullet may only use words from the same experience (role, company, dates, that role's bullets) plus the profile's skill list. The checker looks at every number and every word that looks like a name or a tool: capitalised mid-sentence, all caps, mixed case like `gRPC`, or containing `. # + /` like `Node.js` or `CI/CD`. Each one must be in that evidence.

One bad term drops the whole bullet. I chose not to cut the word out, because removing a word can change what a sentence claims.

A bullet is dropped, with a reason code, when:

| Reason | Meaning |
|---|---|
| `unknown_experience` | It points at a role that isn't in the profile |
| `original_mismatch` | The "original" it quotes isn't one of that role's bullets |
| `ungrounded_number` | It has a number that isn't in that role |
| `job_post_term` | It borrows a name or tool from the job post or the missing skills |
| `ungrounded_term` | It has a name or tool that isn't in that role or the skills |
| `unchanged`, `too_long`, `duplicate` | Empty, the same as before, over 400 characters, or a second rewrite of one bullet |

"Matched skills" are checked the same way. A skill the model lists as both matched and missing is treated as a gap. Missing skills are only ever displayed.

The job post is wrapped in `<job_post>` tags and the prompt calls it untrusted data. But the real protection is that words from the post never count as evidence, so a post that says "mention AWS" can't get AWS into a bullet.

### 3. Cover letters: checked sentence by sentence

`src/lib/letter/verify.ts`, `src/lib/letter/lexicon.ts`

Evidence for a letter is the profile, the bullets the user approved, and the job's saved title and company. The checker splits the letter into sentences with `Intl.Segmenter` and drops any sentence that:

- mentions a missing skill (short names like "Go" are matched case-sensitively, so the verb "go" is fine),
- has a number not in the evidence, including spelled-out numbers ("eight", "yirmi beş", "خمسة وعشرون") and Arabic-Indic digits,
- has a name or tool from the job post, or any other name or tool not in the evidence,
- has a placeholder like `[Company]`, `TBD` or `___`.

The rest of the letter stays. If the greeting or sign-off fails, it is replaced with a fixed template. The candidate's name is added by code at the end, never by the model. If more than half the sentences are dropped, or fewer than two paragraphs survive, the letter isn't saved.

Turkish needs extra care: suffixes are glued to names ("İngilizcede", "VYBE'yi"), and "İzmir" must equal "Izmir". The checker folds case and accents and accepts a short suffix on a known word, but never on an odd-shaped name, so "RotaTrack" can't pass as "Rota" plus a suffix.

### 4. Source tracking per bullet

Every tailored bullet is stored with `experience_id` (not null), `bullet_index` and the `original` text. The UI shows which role and which bullet it came from.

![Tailored bullets with a notice that one suggestion mentioning AWS was removed, and a "From:" source label on each card](docs/screenshots/match-bullets.png)
*One suggested bullet added AWS, which isn't in this profile, so the checker removed it and says so at the top. Each card shows the original struck through and a "From: role · bullet N" label naming its source.*

When you save, the server takes `original` from the stored profile, not from Claude's copy of it.

### 5. Checks in the database

The browser can't be trusted to send back what the checker approved, so the database enforces the important parts on its own (`supabase/migrations/0004_job_match.sql`):

- `save_match` runs in one transaction and re-checks that each bullet's `original` is exactly the caller's stored bullet at that index. If not, the whole save fails.
- A trigger, `tailored_bullets_guard`, refuses any change to a bullet's job, experience, index or original text.
- Editing a bullet's text sets `edited = true` and clears the approval in the same trigger.
- A check constraint says `accepted_text` is either null or equal to `rewritten`. An approval can never point at text the user didn't see.
- The RLS policy on `tailored_bullets` requires both the job and the source experience to belong to the caller.
- The PDF export reads only `accepted_text`. If the profile bullet changed after approval, the approval is skipped and the original is used.
- `match_check_log` keeps counts and reason codes for each analysis, never CV or job text.

### 6. What the user can still do

You can edit any bullet or letter. Edits are never blocked, because you are the author of your own CV. Words in your edit that aren't in your profile are flagged as a warning, stored with the bullet, and shown for as long as that text is there. A word you were warned about doesn't become evidence for a later cover letter.

### Known limits

- The checker looks at numbers, names and tools. It doesn't understand meaning. "Mentored 3 engineers" reworded as "led 3 engineers" passes, because every checked word is in the source. That is why every bullet needs your approval.
- In Arabic, Arabic-script words can't be compared with a Latin-script CV. Only numbers and Latin words are checked there, and the prompt asks for names in Latin script.
- The match score is the model's judgement. It isn't verified, only bounded to 0 to 100.
- CV reading needs a text layer. Scans and photos are refused, not OCR'd.

## Security

- **RLS on every table.** All 13 tables have row level security on. Users only see their own rows. `app_config`, `extension_log` and the AI usage writes have no client access at all. CV files are stored under a folder named after the user's id, and storage policies check that folder.
- **The service-role key stays on the server.** It is used in exactly one file, `src/lib/supabase/admin.ts`, which imports `server-only` so the build fails if client code ever imports it. It only calls a few database functions that are granted to `service_role` alone. It never runs table queries.
- **AI spending cap.** Each user has a monthly limit, stored in the database (`app_config.ai_monthly_limit_cents`, default 300 cents). Before each Claude call, the server reserves the most the call could cost (input counted pessimistically, output at `max_tokens`). The reservation is a single conditional update, so parallel requests can't overshoot. After the call, it is settled to the real cost from the token usage. Prices for each model live in one file, `src/lib/ai/models.ts`.
- **Mock mode can't reach production.** `AI_MOCK=1` replaces Claude with fixtures for local testing. The build and server refuse to start with it set in production or any Vercel deployment (`src/lib/ai/mock-guard.ts`).
- **Extension tokens.**
  - A token is `hle_` plus 256 random bits. Only its SHA-256 hash is stored, with a name, a short prefix, its source (`manual` or `connect`) and created and last-used dates.
  - Each user can have up to 5 active tokens and revoke any of them in Settings.
  - **One-click connect:** the popup opens `/connect-extension` with a one-time nonce. After you log in and click Allow, the page creates a token and passes it to the extension with `chrome.runtime.sendMessage`. The extension accepts it only from that page, in the tab it opened, with the unexpired nonce, once. If the extension doesn't accept it, the page revokes it right away. Cancel creates nothing.
  - At 5 tokens, the page offers to replace the oldest `connect` token, only after you click. Tokens you made by hand are never replaced.
  - **Disconnect** revokes exactly that token on the server, then forgets it locally.
  - The save API checks the origin against `EXTENSION_ORIGINS`, the token's shape, the body size, and the fields (zod). The database function then finds the owner from the token hash. No user id ever comes from the request. Saves are limited to 60 an hour per user.
  - The extension asks for `activeTab`, `scripting` and `storage` only. No host permissions, no background crawling.
- **Security tests against a real database.** `npm.cmd run test:security` creates real test users on the Supabase project and tries to break the rules: user B reading, changing or deleting A's data and files, anon calling the AI cost functions, attaching a bullet to someone else's experience, saving a bullet whose original doesn't match, bypassing the export limit, using a revoked token. See [Testing](#testing).

## Tech stack

| Part | What I used |
|---|---|
| App | Next.js 16 (App Router, server actions), React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Auth, database, files | Supabase: Auth (email and Google), Postgres with RLS, Storage |
| AI | Claude API through `@anthropic-ai/sdk`. Opus 5.5 reads CVs; Sonnet 5.5 does job match and letters |
| Validation | zod 4 on every AI reply and on API and form input |
| CV text | `unpdf` for PDF, `mammoth` for .docx |
| PDF export | `puppeteer-core` with `@sparticuz/chromium` on Vercel. Inter and IBM Plex Sans Arabic fonts embedded |
| Drag and drop | `@dnd-kit/core` |
| Extension | Chrome Manifest V3, TypeScript, bundled with esbuild |
| Tests | Vitest, Node's built-in test runner for the database tests |
| Hosting | Vercel (functions in Dublin, next to the Supabase region in Ireland) |

## Architecture

```mermaid
flowchart LR
    subgraph Client
        B[Browser<br/>React pages]
        X[Chrome extension<br/>Save to Hirelight]
    end

    subgraph Vercel["Vercel (dub1)"]
        N[Next.js 16<br/>server actions + API routes]
        V[Truth checker<br/>grounding / verify]
        P[Headless Chromium<br/>PDF export]
    end

    subgraph Supabase["Supabase (eu-west-1)"]
        A[Auth]
        D[(Postgres<br/>RLS on every table)]
        S[Storage<br/>CV files]
    end

    C[Claude API]

    B -- session cookie --> N
    X -- Bearer hle_ token, CORS --> N
    N --> A
    N -- user's own session, RLS applies --> D
    N -- service role: AI cap + extension functions only --> D
    N --> S
    N -- prompt --> C
    C -- JSON reply --> V
    V -- checked result --> N
    N --> P
```

## Testing

Counts from the last run on my machine:

| Suite | Command | Tests | What it covers |
|---|---|---|---|
| Unit | `npm.cmd test` | 575 in 32 files | The truth checkers (CV grounding, match verify, letter verify, term rules for EN/TR/AR), CV text extraction and scanned-PDF detection, date parsing, prompts, AI mock guard, server actions with a stubbed Supabase, export HTML and real PDF rendering with local Chrome, extension API routes and token handling, connect flow, URL normalizing, reminder time maths in time zones, tracker board logic, password reset |
| Security | `npm.cmd run test:security` | 76 in 10 files | Runs against the real Supabase project in `.env.local`. Cross-user isolation for every table and for storage, AI cost functions blocked for app users, `save_profile` and `save_match` rules, the bullet guard trigger, cover letter privacy, export limit, reminders, extension token hashing, revoking, the 5-token limit, connect replace-oldest and the hourly save limit |
| Extension | `npm.cmd run test:extension` | 95 in 6 files | Field extraction from saved LinkedIn pages (2026 job view, search pane, public page, an unknown layout), JSON-LD and generic pages, the popup's API calls, the connect handshake (nonce, origin, tab, once only), disconnect, and the built bundle |
| Live AI | `npm.cmd run test:ai` | 1 | Sends the sample CV to Claude and checks it copies the CV without inventing or improving anything. Costs money, so I run it by hand |

Run `npm.cmd install` inside `extension/` once before the extension tests.

## Why I built this

I built this because I was struggling with job applications. I had a resume, but I was never sure it fit the job I was applying for. I was also getting rejections without knowing why. So I decided to build a tool that helps me, and other applicants, tailor their resume to each job.

What mattered most to me was the rule that the AI never invents anything. I didn't want fake experience or skills on my resume just to match a job post.

## What I learned

While working on this project, I learned how to make AI output you can actually trust by checking it in code, not just in the prompt. I also learned how to handle Arabic and Turkish text correctly (right-to-left layout, number formats), and how to build a Chrome extension with secure one-click sign-in.

## Local setup (Windows)

You need Node.js 20.9 or newer (the Next.js 16 minimum) and a Supabase project. In PowerShell, use `npm.cmd` and `npx.cmd`.

```powershell
npm.cmd install                # also downloads Chrome for Testing, used for PDF export and its tests
copy .env.example .env.local   # then fill in the values
npx.cmd supabase link          # once, to your project
npx.cmd supabase db push       # applies supabase/migrations
npm.cmd run dev
```

Open http://localhost:3000.

`.env.local` needs:

| Name | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | From Supabase, Project Settings, API. The anon key is public by design |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only. Never prefix it with `NEXT_PUBLIC_` |
| `ANTHROPIC_API_KEY` | Not needed with `AI_MOCK=1` |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` |
| `EXTENSION_ORIGINS` | `chrome-extension://keangmekinmohnkncijadngolelcmkkm` |
| `CHROME_PATH` | Optional. A local Chrome to use for PDF export |

**Testing without spending money.** Add `AI_MOCK=1` to `.env.local`. CV reading, job match and letters then return fixtures from `tests/fixtures/` instead of calling Claude, and no usage is reserved. Upload `tests/fixtures/cv/sample-cv.pdf` and paste `tests/fixtures/match/sample-job-post.txt` to see the whole flow. The fixtures include one invented bullet and invented letter sentences on purpose, so you can see the checker drop them.

The monthly AI cap is in the database, not in env. To change it:

```sql
update public.app_config set value = '500' where key = 'ai_monthly_limit_cents';
```

## Deploying to Vercel

Production is https://hirelight-lilac.vercel.app (team slug `omar`). Supabase runs in Ireland (eu-west-1), so `vercel.json` pins functions to Dublin (`dub1`). It also gives the export functions 2 GB of memory and 30 seconds.

**1. Vercel project.** Import the GitHub repo (framework: Next.js). Region and function limits come from `vercel.json`.

**2. Environment variables** (Settings, Environment Variables):

| Name | Environments | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Production, Preview | From Supabase, Project Settings, API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Production, Preview | Public by design; RLS protects the data |
| `SUPABASE_SERVICE_ROLE_KEY` | Production, Preview | Mark Sensitive (bypasses RLS) |
| `ANTHROPIC_API_KEY` | Production, Preview | Mark Sensitive |
| `EXTENSION_ORIGINS` | Production, Preview | `chrome-extension://keangmekinmohnkncijadngolelcmkkm` (comma-separate more IDs) |
| `NEXT_PUBLIC_SITE_URL` | Production only | `https://hirelight-lilac.vercel.app`, no trailing slash. Previews then use their own URL |

`NEXT_PUBLIC_*` values are baked in at build time. After adding or changing one, redeploy. Never set `AI_MOCK` on Vercel: the build refuses to run with it. Sensitive variables can't be added to the Development environment; local dev uses `.env.local`.

**3. Supabase Auth URLs** (Authentication, URL Configuration):

- Site URL: `https://hirelight-lilac.vercel.app`
- Redirect URLs:
  - `https://hirelight-lilac.vercel.app/auth/callback**`
  - `https://hirelight-*-omar.vercel.app/**` (preview deployments)
  - `http://localhost:3000/auth/callback**`

The trailing `**` matters. The password-reset email links to `/auth/callback?next=/reset-password`, and Supabase matches the whole URL, query included. A redirect that isn't allowed is silently replaced by the Site URL, and the reset link lands on the home page instead of the form. If a preview URL has a different team suffix than `-omar`, use that suffix in the wildcard. The Google OAuth client's redirect URI is Supabase's own callback, so it doesn't change.

**4. Database.** Push pending migrations with `npx.cmd supabase db push --remote` before deploying. Check with `npx.cmd supabase migration list --remote`: every local migration should have a remote match.

**5. Smoke test after deploying.**

1. Sign up with email, confirm, sign in. Sign in with Google: you land on the Vercel domain, not localhost.
2. Upload a CV, analyse a job, approve a bullet, then Export tailored CV (A4 and Letter).
3. Write an Arabic letter and Download PDF. Check the text reads right to left and copies out in order.
4. Signed out, open `/api/export/cv?jobId=<a real id>`: you get 401. Signed in as another user: 404.
5. The build log shows no AI_MOCK error, and `/api/cv/parse` makes real Claude calls.
6. Move a job to Applied: the follow-up dialog suggests a date 7 days ahead. Set it to today: the card says "Follow up today" and the bell shows 1. Snooze moves it 3 days ahead.

**PDF notes.** `@sparticuz/chromium` and `puppeteer-core` must target the same Chromium major. They're pinned (153.0.0 and 25.11.0, Chrome 153); upgrade them together. The PDF uses IBM Plex Sans Arabic rather than the web page's Noto Sans Arabic, because Noto's builds draw dotted letters as a base plus separate dots, and PDF text extraction then loses the dots.

## Browser extension setup

The extension lives in `extension/` and is built separately from the app.

### Build and load it in Chrome (unpacked)

```powershell
cd extension
npm.cmd install
npm.cmd run build:dev     # talks to http://localhost:3000  (npm.cmd run build for production)
```

1. Open `chrome://extensions`, turn on Developer mode (top right), click Load unpacked, and pick the `extension\dist` folder.
2. The ID should be `keangmekinmohnkncijadngolelcmkkm`. It's fixed by the public key in `extension/manifest.json`. Put `EXTENSION_ORIGINS=chrome-extension://keangmekinmohnkncijadngolelcmkkm` in `.env.local` and restart `npm.cmd run dev`.
3. Pin the extension (puzzle icon, then pin), click its icon, then click Connect to Hirelight. In the tab that opens, log in if asked and click Allow.
4. Open a LinkedIn job, click the Hirelight icon, check the fields and click Save to tracker.
5. After changing extension code, build again and click the reload icon on the extension's card in `chrome://extensions`.

`HIRELIGHT_URL=https://… npm.cmd run build` builds against another server, for example a preview deployment. Plain `http` is allowed only for localhost. The manifest's `externally_connectable` lists only the connect page on the server the build talks to.

Pasting a token from Settings still works, under Advanced in the popup.

### How it reads a page

Nothing runs until you click the toolbar icon. The click grants `activeTab` for that one tab, and the popup injects `extract.js` once. Fields come from, in order: LinkedIn's own layout (job view, search detail pane, public page), then schema.org `JobPosting` JSON-LD (most job boards), then the page itself (`h1` or `og:title`, `og:site_name`, the main content). Text you selected on the page always wins for the description.

Links are stored normalized (`src/lib/jobs/normalize-url.ts`, shared with the extension). LinkedIn search pages become `/jobs/view/<id>/`, tracking parameters are dropped, and a unique index makes "one job per link" safe under races.

### Signing key

`extension/key.pem` is the extension's private key (git-ignored). Keep a backup: it keeps the extension ID stable. If it's lost, `npm.cmd run make-key` makes a new one, and the ID and `EXTENSION_ORIGINS` change.

## Roadmap

- **Interview practice.** Practice questions for a saved job, answered from your own profile.
- **Daily email reminders digest.** Opt-in, off by default. One email a day with due follow-ups and interviews in the next 48 hours. The plan: a `due_reminder_digest` function only `service_role` can run, a send log with a unique key per user and day so a retried run can't send twice, and a Vercel cron route protected by a secret. Waiting on an email provider account.
- **Chrome Web Store.** Needs the developer registration, a privacy policy page and a reason for each permission (`activeTab` and `scripting` to read the page you clicked on, `storage` to keep your token). The store doesn't accept a `key` in the manifest, so the store build drops it and its ID gets added to `EXTENSION_ORIGINS` next to the unpacked one.
