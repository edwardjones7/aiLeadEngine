import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { reverseSync } from "@/lib/services/close";
import { resolveCloseApiKey } from "@/lib/services/close-key";

const STALE_REVERSE_SYNC_MS = 45 * 60 * 1000;

/**
 * POST /api/cron/close-reverse-sync
 * Pulls updates from Close CRM back into Overlord.
 * Auth: CRON_SECRET header OR authenticated admin session.
 */
export async function POST(request: Request) {
  try {
    // Auth: cron secret or admin session
    const cronSecret = request.headers.get("authorization")?.replace("Bearer ", "");
    if (cronSecret && cronSecret === process.env.CRON_SECRET) {
      // Authenticated via cron secret
    } else {
      const session = await auth();
      if (!session?.user || (session.user as { role?: string }).role !== "ADMIN") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const closeKeyResult = await resolveCloseApiKey();
    if (!closeKeyResult.apiKey) {
      return NextResponse.json(
        { error: closeKeyResult.error || "Close API key not configured" },
        { status: 400 }
      );
    }

    // Check for already-running reverse sync
    const runningJob = await prisma.backgroundJob.findFirst({
      where: {
        type: "CLOSE_REVERSE_SYNC",
        status: { in: ["QUEUED", "RUNNING"] },
      },
    });
    if (runningJob) {
      const anchorTime = runningJob.startedAt || runningJob.createdAt;
      const ageMs = Date.now() - anchorTime.getTime();

      if (ageMs >= STALE_REVERSE_SYNC_MS) {
        await prisma.backgroundJob.update({
          where: { id: runningJob.id },
          data: {
            status: "FAILED",
            error: `Marked stale after ${Math.round(ageMs / 60000)}m without completion`,
            completedAt: new Date(),
          },
        });
      } else {
        return NextResponse.json(
          { error: "A reverse sync is already running", jobId: runningJob.id },
          { status: 409 }
        );
      }
    }

    // Check there are leads to sync
    const syncableCount = await prisma.lead.count({
      where: { closeLeadId: { not: null } },
    });
    if (syncableCount === 0) {
      return NextResponse.json(
        { error: "No leads synced to Close CRM yet" },
        { status: 400 }
      );
    }

    // Create background job
    const job = await prisma.backgroundJob.create({
      data: {
        type: "CLOSE_REVERSE_SYNC",
        status: "QUEUED",
        attempts: 1,
        maxAttempts: 1,
        payload: JSON.stringify({ syncableLeads: syncableCount }),
        result: JSON.stringify({
          phase: "FETCHING",
          total: syncableCount,
          checked: 0,
          updated: 0,
          statusChanges: 0,
          errors: [],
          logs: [],
        }),
      },
    });

    // Fire and forget
    reverseSync(job.id).catch(async (error) => {
      console.error("Close reverse sync failed:", error);
      await prisma.backgroundJob
        .update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            error: error instanceof Error ? error.message : "Unknown error",
            completedAt: new Date(),
          },
        })
        .catch(() => {});
    });

    return NextResponse.json(
      {
        jobId: job.id,
        message: "Close reverse sync started",
        syncableLeads: syncableCount,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error("Error starting Close reverse sync:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
