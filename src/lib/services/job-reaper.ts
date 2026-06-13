// ============================================================
// Stale background-job reaper
// ------------------------------------------------------------
// Background jobs run "fire and forget" inside the serverless/Node
// invocation that created them (see runFullPipeline). If that process is
// interrupted — a dev-server reload, a sleep, or a serverless maxDuration
// timeout — the async work stops without ever writing COMPLETED/FAILED, so
// the BackgroundJob row is orphaned at RUNNING forever. The "already
// running" guards then report a phantom active job and block every future
// run with a 409.
//
// This helper detects those zombies (no progress past a threshold) and
// auto-fails them, so a crashed run self-heals on the next trigger instead
// of wedging the system. The latest `logs[].ts` written by updateJobProgress
// acts as a heartbeat; we fall back to startedAt/createdAt.
// ============================================================

import { prisma } from "@/lib/prisma";

type ReapableJob = {
  id: string;
  result: string | null;
  startedAt: Date | null;
  createdAt: Date;
};

// A job with no progress for this long is considered dead. Generous enough to
// clear the longest legitimate gap between progress writes (e.g. a long Apify
// actor run), small enough to self-heal quickly. Override via env.
const STALE_JOB_TIMEOUT_MS = (() => {
  const raw = Number(process.env.STALE_JOB_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 15 * 60 * 1000; // 15 min
})();

/** Most recent sign of life: latest progress-log timestamp, else startedAt/createdAt. */
function lastActivityMs(job: ReapableJob): number {
  let latest = 0;
  if (job.result) {
    try {
      const parsed = JSON.parse(job.result) as { logs?: Array<{ ts?: string }> };
      const logs = Array.isArray(parsed?.logs) ? parsed.logs : [];
      for (const entry of logs) {
        const t = entry?.ts ? Date.parse(entry.ts) : NaN;
        if (Number.isFinite(t) && t > latest) latest = t;
      }
    } catch {
      /* unparseable result — fall back to timestamps below */
    }
  }
  if (job.startedAt) latest = Math.max(latest, job.startedAt.getTime());
  latest = Math.max(latest, job.createdAt.getTime());
  return latest;
}

async function failStaleJob(job: ReapableJob, ageMs: number): Promise<void> {
  let result = job.result;
  try {
    const parsed = job.result ? JSON.parse(job.result) : {};
    parsed.phase = "FAILED";
    parsed.errors = Array.isArray(parsed.errors) ? parsed.errors : [];
    parsed.errors.push({
      phase: "PIPELINE",
      message: `Auto-failed as stale: no progress for ${Math.round(ageMs / 60000)} min (process likely died mid-run).`,
    });
    result = JSON.stringify(parsed);
  } catch {
    /* keep original result if it can't be parsed */
  }

  await prisma.backgroundJob
    .update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        error: `Stale job auto-cleared: no progress for ${Math.round(ageMs / 60000)} min.`,
        completedAt: new Date(),
        ...(result ? { result } : {}),
      },
    })
    .catch(() => {
      /* best-effort; another request may have already reaped it */
    });
}

/**
 * Find the genuinely-active job of the given type(s), reaping any stale
 * (orphaned-at-RUNNING) jobs along the way. Returns the live job if one is
 * still making progress, otherwise null. Drop-in replacement for the inline
 * `backgroundJob.findFirst({ status: { in: ["QUEUED","RUNNING"] } })` guards.
 */
export async function findActiveJobReapingStale(
  types: string[],
  options: { staleMs?: number } = {}
): Promise<{ id: string; type: string; status: string } | null> {
  const staleMs =
    Number.isFinite(options.staleMs) && (options.staleMs as number) > 0
      ? (options.staleMs as number)
      : STALE_JOB_TIMEOUT_MS;
  const candidates = await prisma.backgroundJob.findMany({
    where: {
      type: { in: types },
      status: { in: ["QUEUED", "RUNNING"] },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      type: true,
      status: true,
      result: true,
      startedAt: true,
      createdAt: true,
    },
  });

  const now = Date.now();
  let active: { id: string; type: string; status: string } | null = null;

  for (const job of candidates) {
    const ageMs = now - lastActivityMs(job);
    if (ageMs > staleMs) {
      await failStaleJob(job, ageMs);
      continue;
    }
    // Newest live job wins (candidates are ordered desc by createdAt).
    if (!active) active = { id: job.id, type: job.type, status: job.status };
  }

  return active;
}
