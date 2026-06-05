import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { executeDueOutboundSteps } from "@/lib/services/outbound-execution";

export const maxDuration = 300;

/**
 * POST /api/cron/outbound-execute
 * Executes due outbound sequence steps (email/linkedin/phone) for deployed sequences.
 * Auth: CRON_SECRET bearer token OR authenticated admin user.
 */
export async function POST(request: Request) {
  try {
    const cronSecret = request.headers.get("authorization")?.replace("Bearer ", "");
    if (cronSecret && cronSecret === process.env.CRON_SECRET) {
      // Authenticated via cron secret
    } else {
      const session = await auth();
      if (!session?.user || session.user.role !== "ADMIN") {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const existing = await prisma.backgroundJob.findFirst({
      where: {
        type: "OUTBOUND_EXECUTION",
        status: { in: ["QUEUED", "RUNNING"] },
      },
    });
    if (existing) {
      return NextResponse.json(
        { error: "An outbound execution job is already running", jobId: existing.id },
        { status: 409 }
      );
    }

    const job = await prisma.backgroundJob.create({
      data: {
        type: "OUTBOUND_EXECUTION",
        status: "RUNNING",
        attempts: 1,
        maxAttempts: 1,
        startedAt: new Date(),
        payload: JSON.stringify({ source: "cron-outbound-execute" }),
        result: JSON.stringify({
          phase: "RUNNING",
          sequencesScanned: 0,
          sequencesCompleted: 0,
          stepsExecuted: 0,
          stepsFailed: 0,
          stepsSkipped: 0,
          channelBreakdown: {},
          errors: [],
        }),
      },
    });

    try {
      const result = await executeDueOutboundSteps();
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          result: JSON.stringify({
            phase: "COMPLETE",
            ...result,
          }),
        },
      });

      return NextResponse.json({
        jobId: job.id,
        message: "Outbound execution completed",
        ...result,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Outbound execution failed";
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          completedAt: new Date(),
          error: message,
        },
      });

      return NextResponse.json({ error: message, jobId: job.id }, { status: 500 });
    }
  } catch (error) {
    console.error("Error executing outbound automation:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}

