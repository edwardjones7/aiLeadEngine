# Outbound Lead Engine (Classroom Safe)

Start here for full step-by-step onboarding:
- [`ONBOARDING_SETUP.md`](./ONBOARDING_SETUP.md)

This project is prepared for classroom use:
- no live API keys in project files
- no linked Vercel project metadata
- no hardcoded personal admin credentials
- seed script defaults to a clean workspace with no lead records

## Prerequisites

- Node.js 18+
- npm
- PostgreSQL-compatible database (Neon/Postgres)

## Quick Start

1. Install dependencies:

```bash
npm install
```

2. Create local env file:

```bash
cp .env.example .env.local
```

3. Edit `.env.local` and set your own values:
- Required: `DATABASE_URL`, `NEXTAUTH_SECRET`
- Required for AI lead generation: `ANTHROPIC_API_KEY`
- Required for enrichment/search: `SERPER_API_KEY`
- Optional integrations: `APOLLO_API_KEY`, `INSTANTLY_API_KEY`, `CLOSE_API_KEY`, `APIFY_API_TOKEN`
- Admin bootstrap: `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`

4. Create/update DB schema:

```bash
npm run db:push
```

5. Seed defaults:

```bash
npm run db:seed
```

Notes:
- Seed creates admin/settings/frameworks/triggers/ICP only (no lead records).

6. Start app:

```bash
npm run dev
```

## Student Handoff Notes

- Each student should use their own `.env.local` with their own API keys and database.
- Never commit `.env` or `.env.local`.
- If re-sharing the folder, delete local runtime files like `.env.local`, `.next`, and `node_modules` first.
# Elenos-Lead-Engine
