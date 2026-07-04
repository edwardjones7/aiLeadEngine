/**
 * One-time import of prisma/prospects-seed.json into the prospects table.
 *
 * Usage:
 *   npx tsx scripts/import-prospects.ts --yes            # against .env.local DB
 *   ENV_FILE=.env.production.local npx tsx scripts/import-prospects.ts --yes
 *   npx tsx scripts/import-prospects.ts --yes --force    # wipe table + reimport
 *
 * No plain .env exists in this repo, so the env file is loaded explicitly.
 */
import { config } from "dotenv";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

config({ path: process.env.ENV_FILE ?? ".env.local" });

const DATE_FIELDS = ["firstTouch", "lastTouch", "nextStepDate"] as const;

async function main() {
  const args = process.argv.slice(2);
  const yes = args.includes("--yes");
  const force = args.includes("--force");

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (check ENV_FILE)");
  const host = new URL(url).host;

  const seedPath = resolve(__dirname, "../prisma/prospects-seed.json");
  const seed: Record<string, unknown>[] = JSON.parse(readFileSync(seedPath, "utf8"));

  console.log(`Database host: ${host}`);
  console.log(`Seed rows:     ${seed.length}`);
  if (!yes) {
    console.log("Dry run — pass --yes to import.");
    return;
  }

  const { PrismaClient } = await import("@prisma/client");
  const { PrismaNeon } = await import("@prisma/adapter-neon");
  const adapter = new PrismaNeon({ connectionString: url });
  const prisma = new PrismaClient({ adapter });

  try {
    const existing = await prisma.prospect.count();
    if (existing > 0 && !force) {
      console.log(`Aborting: prospects table already has ${existing} rows. Pass --force to wipe and reimport.`);
      return;
    }
    if (existing > 0 && force) {
      const { count } = await prisma.prospect.deleteMany();
      console.log(`Deleted ${count} existing rows (--force).`);
    }

    const data = seed.map((row) => {
      const out: Record<string, unknown> = { ...row };
      for (const f of DATE_FIELDS) {
        out[f] = typeof out[f] === "string" ? new Date(`${out[f]}T00:00:00.000Z`) : null;
      }
      return out;
    });

    const result = await prisma.prospect.createMany({ data: data as never });
    console.log(`Imported ${result.count} prospects.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
