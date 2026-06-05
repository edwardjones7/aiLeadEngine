import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { batchSyncToClose } from "@/lib/services/close";
import { resolveCloseApiKey } from "@/lib/services/close-key";

// Vercel serverless function timeout — batch sync may take several minutes
export const maxDuration = 300;
const STALE_CLOSE_SYNC_MS = 45 * 60 * 1000;

const batchSyncSchema = z.object({
  ids: z
    .array(z.string())
    .min(1, "At least one lead ID required"),
});

// ============================================================
// POST /api/leads/batch-close-sync — Batch sync leads to Close CRM
// ============================================================

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = batchSyncSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { ids } = parsed.data;

    // Check for already-running Close sync job
    const runningJob = await prisma.backgroundJob.findFirst({
      where: {
        type: "CLOSE_SYNC",
        status: { in: ["QUEUED", "RUNNING"] },
      },
    });
    if (runningJob) {
      const anchorTime = runningJob.startedAt || runningJob.createdAt;
      const ageMs = Date.now() - anchorTime.getTime();

      if (ageMs >= STALE_CLOSE_SYNC_MS) {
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
          { error: "A Close CRM sync is already running", jobId: runningJob.id },
          { status: 409 }
        );
      }
    }

    const closeKeyResult = await resolveCloseApiKey();
    if (!closeKeyResult.apiKey) {
      return NextResponse.json(
        { error: closeKeyResult.error || "Close CRM API key not configured. Set CLOSE_API_KEY or add closeApiKey in settings." },
        { status: 400 }
      );
    }

    // Verify leads exist
    const leadCount = await prisma.lead.count({
      where: {
        id: { in: ids },
        ...(session.user.role === "MEMBER"
          ? { assignedToId: session.user.id }
          : {}),
      },
    });

    if (leadCount === 0) {
      return NextResponse.json(
        { error: "No matching leads found" },
        { status: 400 }
      );
    }

    // Create background job
    const job = await prisma.backgroundJob.create({
      data: {
        type: "CLOSE_SYNC",
        status: "RUNNING",
        startedAt: new Date(),
        attempts: 1,
        maxAttempts: 1,
        payload: JSON.stringify({ ids, userId: session.user.id }),
        result: JSON.stringify({
          phase: "SYNCING",
          total: leadCount,
          synced: 0,
          created: 0,
          updated: 0,
          errors: [],
          logs: [],
        }),
      },
    });

    // Fire and forget
    batchSyncToClose(ids, session.user.id, job.id).catch(async (error) => {
      console.error("Batch Close sync failed:", error);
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
        message: `Syncing ${leadCount} leads to Close CRM`,
        leadCount,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error("Error starting batch Close sync:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
