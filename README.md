<p align="center">
  <img src="src/images/logo.png" alt="Elenos" width="120" />
</p>

<h1 align="center">Elenos Lead Engine</h1>

<p align="center">
  An AI sales-development rep that finds the right business owners, qualifies them, researches them, and writes the first message — so a human only steps in for the conversation.
</p>

---

## What it is

The in-house lead engine for **[Elenos](https://elenos.ai)** — a software studio that builds websites, custom systems, and AI operators for service businesses.

The tool exists to **find and qualify the kind of owners Elenos sells to**, then prepare them for outreach. It discovers leads, scores them against Elenos's Ideal Customer Profile with Claude, deep-enriches the qualified ones, drafts brand-voiced outreach, and syncs everything to the team's CRM and sending tools.

### Who the leads are

Small-to-mid **service-business owners** — $400K–$5M annual revenue, 2–25 employees, usually owner-operated. Home-service trades (HVAC, plumbing, electrical, roofing, landscaping, cleaning, pest control, painting) and local professional services (real estate, insurance, med spa, chiropractic, bookkeeping). Most are *burned buyers* who've been let down by a prior agency — so qualification and messaging have to show real industry literacy.

### What gets sold to them

A productized, website-first ladder: **Website System** ($1,297–$3,500) → **Website + Lead System** ($3,500–$5,500) → hosting/care retainers → AI operators → custom software → fractional-CTO partnership. The entry CTA is a free 30-minute discovery call.

## The pipeline

`runFullPipeline()` ([`src/lib/services/pipeline.ts`](src/lib/services/pipeline.ts)) is the heart of the system. It chains:

```
Discover  →  Score  →  Enrich  →  Write  →  Sync
(Apollo/    (Claude    (Serper +   (brand-   (Close CRM
 Apify)      vs ICP)    scrape +    voice      + Instantly)
                        social)     sequences)
```

1. **Discover** — Pull leads from Apollo / Apify.
2. **Score** — Claude grades each lead against the ICP; marks `QUALIFIED` / `DISQUALIFIED`.
3. **Enrich** — For qualified leads: Serper search, web scraping, and social lookups build a fuller picture.
4. **Write** — Generate personalized outreach sequences in Elenos's voice.
5. **Sync** — Push to Close (CRM) and Instantly (email sending).

Each `Lead` moves through a status machine (`DISCOVERED → SCORING → QUALIFIED → ENRICHED → SEQUENCED → DEPLOYED → REPLIED → MEETING_BOOKED`).

## Architecture

- **Framework** — Next.js 14 (App Router), React 18, TypeScript.
- **UI** — Tailwind + shadcn/Radix primitives. Authenticated pages under `src/app/(authenticated)/`, admin under `(authenticated)/admin/`.
- **Database** — PostgreSQL via Prisma + the Neon serverless adapter. `Lead` is the central entity; `Batch`, `Activity`, `BackgroundJob`, and `SystemSetting` support it.
- **Auth** — NextAuth v5 (JWT, credentials provider). Roles: `ADMIN | MEMBER`.
- **Background jobs** — Long-running work (discovery, enrichment, deploy) doesn't block the request. Routes create a `BackgroundJob`, fire the service "fire-and-forget," return `202` with a `jobId`, and the UI polls for progress. No external queue — jobs run inside the serverless invocation.
- **Services layer** ([`src/lib/services/`](src/lib/services/)) — All external integrations and business logic. API routes are thin wrappers. Key modules: `apollo.ts`, `apify.ts`, `serper.ts` / `scraper.ts` / `social.ts`, `enrichment-provider.ts` (fan-out abstraction), `claude.ts`, `close*.ts`, `instantly.ts`, `cost-tracking.ts`.
- **Config & secrets** — Resolved through `getSystemSetting(key)`: in-app DB setting → mapped env var → null. Set keys under **Admin → Settings** or via env.

## Tech stack

`Next.js 14` · `React 18` · `TypeScript` · `Prisma` + `Neon Postgres` · `NextAuth v5` · `Tailwind` + `Radix` · `@anthropic-ai/sdk` (Claude) · `Zod` · `Recharts`

## Quick start

**Prerequisites:** Node.js 18+, npm, a PostgreSQL-compatible database (Neon/Postgres).

```bash
# 1. Install
npm install

# 2. Configure environment
cp .env.example .env.local
#    then edit .env.local (see below)

# 3. Create the schema
npm run db:push

# 4. Seed defaults (admin user, settings, ICP, frameworks, triggers — no lead records)
npm run db:seed

# 5. Run
npm run dev
```

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection (required) |
| `NEXTAUTH_SECRET` | Session signing (required) |
| `ANTHROPIC_API_KEY` | Claude scoring & generation (required) |
| `SERPER_API_KEY` | Enrichment search (required) |
| `APOLLO_API_KEY` | Lead discovery (optional) |
| `APIFY_API_TOKEN` | Alt source + enrichment actors (optional) |
| `INSTANTLY_API_KEY` | Email sequence deployment (optional) |
| `CLOSE_API_KEY` / `CLOSE_WEBHOOK_SECRET` | CRM sync + webhook (optional) |
| `CRON_SECRET` | Bearer auth for `/api/cron/*` (optional) |
| `ADMIN_EMAIL` / `ADMIN_NAME` / `ADMIN_PASSWORD` | First admin bootstrap |

> **Setup, deployment, Vercel cron schedules, and the Close webhook are documented in detail in [`ONBOARDING_SETUP.md`](./ONBOARDING_SETUP.md) — read it for anything environment-related.**

## Scripts

```bash
npm run dev            # Start the dev server
npm run build          # prisma generate && next build
npm run lint           # next lint

npm run db:push        # Push schema to DB without a migration (preferred for local dev)
npm run db:migrate     # prisma migrate dev (create + apply a migration)
npm run db:seed        # Seed admin + settings + ICP + frameworks + triggers (no leads)
npm run db:studio      # Open Prisma Studio
npm run db:reset       # Reset the DB (destructive)
```

There is no test suite. After schema changes, `prisma generate` runs automatically via `build` and `postinstall`.

## Brand & voice

Anything user-facing (UI copy, sequences, reply generation) follows the studio voice — **"the Architect"**: short declaratives, deliberate fragments, em-dashes for reframes. No exclamation points, no emoji, no guru jargon. Accent color `#a200ff`. The product is branded **Elenos**, not "Lead Engine," in-app.

Authoritative business context lives in [`.claude/context/`](.claude/context/):

- `elenos-context.json` — brand, voice, offers, founder, current-quarter reality.
- `icp-profile.json` — the full Ideal Customer Profile (demographics, psychology, fears, language, buying triggers).

## Repository layout

```
src/
  app/                       # Next.js routes
    (authenticated)/         # Logged-in pages (admin under /admin)
    api/                     # API routes (cron, webhooks, leads, sequences)
  components/                # UI (ui/ primitives + feature folders: leads/, sequences/, replies/)
  hooks/                     # Client data hooks (use-leads, use-sequences, …)
  lib/
    services/                # External integrations + business logic
    constants.ts             # Lead status machine
  images/logo.png            # Brand mark
prisma/
  schema.prisma              # Data model
  seed.ts                    # Seeds settings/ICP/frameworks/triggers
.claude/context/             # Brand + ICP source of truth
```
