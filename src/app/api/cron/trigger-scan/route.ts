import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { runTriggerScan } from "@/lib/services/trigger-scanner";
import { findActiveJobReapingStale } from "@/lib/services/job-reaper";
import { waitUntil } from "@vercel/functions";

// Vercel serverless function timeout — trigger scan can be long-running
// Capped at the Hobby plan ceiling (300s). Raising this above 300 fails the
// deploy with invalid_max_duration; Pro allows up to 800.
export const maxDuration = 300;

/**
 * POST /api/cron/trigger-scan
 * Starts a trigger event scan across all active trigger configs.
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

    // Check for already-running trigger scan (stale/orphaned jobs are auto-failed)
    const runningJob = await findActiveJobReapingStale(["TRIGGER_SCAN"]);
    if (runningJob) {
      return NextResponse.json(
        { error: "A trigger scan is already running", jobId: runningJob.id },
        { status: 409 }
      );
    }

    // Verify active trigger configs exist
    const configCount = await prisma.triggerConfig.count({
      where: { isActive: true },
    });
    if (configCount === 0) {
      return NextResponse.json(
        { error: "No active trigger configurations found" },
        { status: 400 }
      );
    }

    // Create background job
    const job = await prisma.backgroundJob.create({
      data: {
        type: "TRIGGER_SCAN",
        status: "QUEUED",
        attempts: 1,
        maxAttempts: 1,
        payload: JSON.stringify({ configCount }),
        result: JSON.stringify({
          phase: "LOADING_CONFIGS",
          configsTotal: configCount,
          configsProcessed: 0,
          queriesRun: 0,
          eventsDetected: 0,
          eventsNew: 0,
          leadsMatched: 0,
          leadsUpdated: 0,
          errors: [],
          logs: [],
        }),
      },
    });

    // Fire and forget
    waitUntil(runTriggerScan(job.id).catch(async (error) => {
      console.error("Trigger scan failed:", error);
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
    }));

    return NextResponse.json(
      { jobId: job.id, message: "Trigger scan started", configCount },
      { status: 202 }
    );
  } catch (error) {
    console.error("Error starting trigger scan:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
