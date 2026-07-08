# Student Onboarding + Setup Guide (CLI + AI Coding Tools)

Use this guide when opening this project in any terminal, CLI agent, or AI coding tool.

## 1. What You Are Setting Up

You will configure:
1. Local app runtime (Node + database + env vars)
2. API providers (Anthropic, Serper, Apollo, Apify, and optional CRM/sending tools)
3. GitHub repository
4. Vercel deployment + environment variables + cron jobs
5. In-app settings (ICP, triggers, frameworks, integrations)

Expected outcome: a fully working lead engine using your own keys, data, and workflows.

## 2. Accounts You Should Create First

Create these accounts before touching code.

| Service | Required | Why it matters | Key/Value you need |
|---|---|---|---|
| Neon or Postgres provider | Yes | App database | `DATABASE_URL` |
| Anthropic | Yes | Scoring + sequence/reply generation | `ANTHROPIC_API_KEY` |
| Serper | Yes | Search enrichment | `SERPER_API_KEY` |
| Apollo | Yes for lead discovery | Lead sourcing via Apollo APIs | `APOLLO_API_KEY` |
| Apify | Optional but recommended | Extra discovery/enrichment sources | `APIFY_API_TOKEN` |
| Close CRM | Optional | CRM sync + webhook ingestion | `CLOSE_API_KEY`, `CLOSE_WEBHOOK_SECRET` |
| Instantly | Optional | Sequence deployment to Instantly | `INSTANTLY_API_KEY` |
| Firecrawl | Optional | Enhanced page scraping | `FIRECRAWL_API_KEY` |
| Jina | Optional | Reader-based scraping fallback | `JINA_API_KEY` |
| Resend | Optional | Send outbound email directly | `RESEND_API_KEY`, `OUTBOUND_FROM_EMAIL` |
| GitHub | Recommended | Source control + Vercel integration | Repo access |
| Vercel | Recommended for hosting | Deployment + cron execution | Project + env vars |

## 3. Open the Project in Your Tool

If you received a zip/folder:
1. Extract/open the project folder.
2. Open a terminal in the project root.
3. Verify tools:

```bash
node -v
npm -v
```

Use Node 18+.

If using an AI coding tool, paste this prompt first:

```text
Read ONBOARDING_SETUP.md and execute sections 4-6 in this workspace. Stop and ask me for any value that requires account login or secret creation.
```

## 4. Local Setup (First Run)

1. Install dependencies:

```bash
npm install
```

2. Create local env file:

```bash
cp .env.example .env.local
```

3. Generate secure secrets:

```bash
openssl rand -base64 32   # use for NEXTAUTH_SECRET
openssl rand -hex 32      # use for CRON_SECRET
```

4. Edit `.env.local` and set your values.

Minimum required to run core pipeline:
- `DATABASE_URL`
- `NEXTAUTH_SECRET`
- `CRON_SECRET`
- `ANTHROPIC_API_KEY`
- `SERPER_API_KEY`
- `APOLLO_API_KEY`
- `ADMIN_EMAIL`
- `ADMIN_NAME`
- `ADMIN_PASSWORD`

5. Create/update schema:

```bash
npm run db:push
```

6. Seed defaults (admin + settings + ICP + frameworks + triggers):

```bash
npm run db:seed
```

7. Start app:

```bash
npm run dev
```

8. Open: `http://localhost:3001`

## 5. First Login + In-App Configuration

1. Log in with `ADMIN_EMAIL` + `ADMIN_PASSWORD` from `.env.local`.
2. Go to `Admin > Settings` and confirm API keys are populated.
3. Go to `Admin > ICP Config` and customize:
- target titles
- industries
- company size
- score threshold
4. Go to `Admin > Triggers` and tune trigger queries/keywords.
5. Go to `Admin > Frameworks` and tailor messaging templates.
6. If using Close CRM, go to `Admin > Close` and configure:
- field mapping
- tag choices
- sync destination smart view

## 6. API Key Placement Rules

This app supports two places for most provider keys:
1. Environment variables (`.env.local` / Vercel env)
2. Admin system settings in-app (`Admin > Settings`)

Use environment variables for production reliability. Use in-app settings for quick iteration.

Common mapping:

| Provider | Env var | In-app setting key |
|---|---|---|
| Anthropic | `ANTHROPIC_API_KEY` | `anthropicApiKey` |
| Serper | `SERPER_API_KEY` | `serperApiKey` |
| Apollo | `APOLLO_API_KEY` | `apolloApiKey` |
| Apify | `APIFY_API_TOKEN` | `apifyApiKey` |
| Close | `CLOSE_API_KEY` | `closeApiKey` |
| Close webhook | `CLOSE_WEBHOOK_SECRET` | `closeWebhookSecret` |
| Instantly | `INSTANTLY_API_KEY` | `instantlyApiKey` |
| Firecrawl | `FIRECRAWL_API_KEY` | `firecrawlApiKey` |
| Jina | `JINA_API_KEY` | `jinaApiKey` |
| Resend | `RESEND_API_KEY` | `resendApiKey` |

Apify actor configuration (in settings):
- `apifyDiscoveryEnabled`, `apifyDiscoveryActorId`
- `apifyEnrichmentEnabled`, `apifyEnrichmentActorId`
- multiple actors supported via comma/newline list
- examples: `apify/website-content-crawler` or `task:username/task-id`

## 7. Connect to GitHub

### Option A (GitHub CLI)

```bash
git init
git add .
git commit -m "Initial classroom-ready setup"
gh repo create your-org/your-repo --private --source . --remote origin --push
```

### Option B (GitHub web)

1. Create empty repo on GitHub.
2. Run:

```bash
git init
git add .
git commit -m "Initial classroom-ready setup"
git remote add origin https://github.com/<you>/<repo>.git
git branch -M main
git push -u origin main
```

## 8. Connect to Vercel

### Recommended (Dashboard)

1. In Vercel, click **Add New Project**.
2. Import your GitHub repo.
3. Framework preset: **Next.js**.
4. Add all required environment variables from `.env.local`.
5. Deploy.

### CLI Alternative

```bash
npm i -g vercel
vercel login
vercel link
```

Then add env vars in Vercel (or dashboard):

```bash
vercel env add DATABASE_URL production
vercel env add NEXTAUTH_SECRET production
vercel env add CRON_SECRET production
# repeat for API keys you use
```

## 9. Production Env Vars Checklist (Vercel)

Set these at minimum in Vercel Production:
1. `DATABASE_URL`
2. `NEXTAUTH_URL` (your production domain)
3. `NEXTAUTH_SECRET`
4. `APP_URL` (your production domain)
5. `NEXT_PUBLIC_APP_URL` (your production domain)
6. `CRON_SECRET`
7. `ANTHROPIC_API_KEY`
8. `SERPER_API_KEY`
9. `APOLLO_API_KEY`
10. `ADMIN_EMAIL`
11. `ADMIN_NAME`
12. `ADMIN_PASSWORD`

Add optional integration keys only if you are using those features.

## 10. Configure Scheduled Jobs (Vercel Cron)

This project has secure cron endpoints that accept `Authorization: Bearer <CRON_SECRET>`.
Set `CRON_SECRET` in Vercel first.

Recommended schedules:
1. `/api/cron/discovery` -> every weekday morning
2. `/api/cron/trigger-scan` -> every 6 hours
3. `/api/sequences/deploy-scheduled` -> every 15 minutes
4. `/api/cron/close-reverse-sync` -> every 15 minutes (if using Close)
5. `/api/cron/outbound-execute` -> every 10-15 minutes (if using outbound automation)

## 11. Close CRM Webhook Setup (Optional)

If using Close:
1. Set `CLOSE_WEBHOOK_SECRET` in env or Admin settings.
2. In Close, create webhook target URL:
- `https://<your-domain>/api/webhooks/close`
3. Send the shared secret in one of these:
- `x-close-webhook-secret` header, or
- `Authorization: Bearer <secret>`
4. Test endpoint:
- `GET /api/webhooks/close` should return `configured: true`

## 12. Outreach Sheet Webhook (Cold-Calling Spreadsheet)

The "Push to Outreach" button on leads appends a row to the **Elenos Outreach**
Google Sheet (`Prospects` tab) so it can be worked as a call list. It writes
through a Google Apps Script web app — one-time setup:

1. Open the Elenos Outreach spreadsheet → Extensions → Apps Script.
2. Replace the default script with:

```js
const SECRET = "paste-a-long-random-string-here";

function doPost(e) {
  const out = (obj) =>
    ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
      ContentService.MimeType.JSON
    );
  try {
    const body = JSON.parse(e.postData.contents);
    if (SECRET && body.secret !== SECRET) {
      return out({ ok: false, error: "invalid secret" });
    }
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(
      body.tab || "Prospects"
    );
    if (!sheet) return out({ ok: false, error: "tab not found" });
    sheet.appendRow(body.row);
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}
```

3. Deploy → New deployment → type **Web app** → Execute as **Me** → Who has
   access: **Anyone**. Copy the web app URL (ends in `/exec`).
4. In the app under `Admin > Settings > Outreach Sheet`, paste the web app URL
   and the same secret. Env fallbacks: `OUTREACH_SHEET_WEBHOOK_URL`,
   `OUTREACH_SHEET_SECRET`.
5. After editing the script, re-deploy (Manage deployments → edit → new
   version) — the URL stays the same.

The pushed row fills: status "New", business name, owner/contact, phone,
email, website, city/state, vertical, top pain signal + source, an A/B/C
priority derived from the ICP score (A ≥ 80, B ≥ 65), and prospect notes from
the recommended angle/score reasoning. Duplicate pushes are blocked unless
confirmed in the UI.

## 13. Sales Rep Sheets in the Portal (portal.elenos.ai)

Sales reps get their own outreach sheet, worked from the client portal. The
rows live in this app's `Prospect` table (`repId` column); the portal reads
and writes them server-to-server through `/api/portal/*`.

Setup:
1. **Shared secret.** Generate one long random string. Set it as
   `PORTAL_API_SECRET` here (env var or `Admin > Settings`) and as
   `LEAD_ENGINE_PORTAL_SECRET` in the portal app (`ElenosWebsite/web`).
   The portal also needs `LEAD_ENGINE_URL` (this app's deployed origin,
   e.g. `https://admin.elenos.ai`).
2. **Supabase.** Run the `reps` table block from `ElenosWebsite/web/lib/schema.sql`
   in the Supabase SQL editor (one-time).
3. **Add the rep twice, same email.** In this app: `Admin > Sales Reps` (name +
   email). In the portal admin: `Reps > Invite a rep` — this sends their
   Supabase magic-link invite. The email is the join key between the two.
4. **Assign leads.** "Push to Outreach" on a lead now asks which sheet the
   row lands on (house list or a rep). The Outreach page has a per-rep filter,
   and each row's Rep column can be reassigned inline.

Reps sign into portal.elenos.ai and land on `/portal/outreach`: their rows,
the prospect brief, and a "log a touch" form (channel, outcome, objection,
next step, notes). Their writes go straight into the `Prospect` row, so
activity shows up live on the Outreach page here. Reps can only reach rows
assigned to them and can only write activity columns — business/contact
fields and priorities stay admin-controlled.

## 14. Final Verification Checklist

Run these checks before class/demo:
1. Login works with admin credentials.
2. `Admin > Settings` shows your keys and limits.
3. `Discover` creates leads (Apollo + Serper + Anthropic active).
4. Enrichment works on at least one lead.
5. Sequence generation works.
6. Optional: Instantly deploy works.
7. Optional: Close sync + webhook ingestion works.
8. Optional: Cron routes execute without auth errors.

## 15. Safe Sharing Rules for Students

1. Never commit `.env` or `.env.local`.
2. Never paste full API keys in chats/screenshots.
3. Rotate keys immediately if exposed.
4. Before sharing project folders, remove local artifacts:
- `.env.local`
- `.next`
- `node_modules`
- `.vercel`

## 16. Quick Troubleshooting

| Symptom | Most likely cause | Fix |
|---|---|---|
| `Unauthorized` on cron routes | Missing or wrong `CRON_SECRET` | Set same `CRON_SECRET` in env and caller |
| `Anthropic API key not configured` | Missing key in env/settings | Add `ANTHROPIC_API_KEY` or `anthropicApiKey` |
| `Serper API key not configured` | Missing key | Add `SERPER_API_KEY` or `serperApiKey` |
| `Apollo API key not configured` | Missing key | Add `APOLLO_API_KEY` or `apolloApiKey` |
| Login fails after seed | Admin env vars not set as expected | Re-run seed with correct `ADMIN_*` values |
| Close webhook returns 503 | Missing webhook secret | Set `CLOSE_WEBHOOK_SECRET` or `closeWebhookSecret` |
| Vercel deploy works but app errors | Missing env vars in Vercel | Copy all required vars from `.env.local` |

---

If you want, create a class-specific copy of this file (for example `ONBOARDING_SETUP_CLASS_A.md`) and pre-fill only non-secret defaults like schedules, target ICP examples, and required integrations.
