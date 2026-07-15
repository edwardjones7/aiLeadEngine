import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { neonConfig } from "@neondatabase/serverless";

// Route non-transactional pool queries over stateless HTTPS fetch instead of
// long-lived WebSockets. A pooled WebSocket that dies silently during an idle
// gap (e.g. while an Apify actor runs) makes the next query hang forever —
// the background pipeline has repeatedly zombied on exactly that. Fetch is
// per-query, so there is no stale connection to inherit. Transactions still
// use a WebSocket.
neonConfig.poolQueryViaFetch = true;

// Next.js patches global fetch with the Vercel Data Cache, which keys on
// URL + body — two identical SQL queries can serve a stale cached result
// instead of hitting the database (the portal API served week-old rep rows
// this way). Database traffic must never touch that cache.
neonConfig.fetchFunction = (input: RequestInfo | URL, init?: RequestInit) =>
  fetch(input, { ...init, cache: "no-store" });

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient() {
  const adapter = new PrismaNeon({
    connectionString: process.env.DATABASE_URL!,
    // Fail fast instead of hanging when a connection can't be established,
    // and retire idle sockets before Neon's proxy kills them under us.
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
