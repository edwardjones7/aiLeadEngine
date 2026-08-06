import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { runFullPipeline } from "@/lib/services/pipeline";
import { resolveCloseApiKey } from "@/lib/services/close-key";
import { findActiveJobReapingStale } from "@/lib/services/job-reaper";
import { waitUntil } from "@vercel/functions";

// Vercel function ceiling (Fluid Compute max) — waitUntil work is bounded by this
// Capped at the Hobby plan ceiling (300s). Raising this above 300 fails the
// deploy with invalid_max_duration; Pro allows up to 800.
export const maxDuration = 300;

/**
 * POST /api/cron/discovery
 * Scheduled discovery run. Respects daily lead limit from SystemSettings.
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

    // Check for already-running pipeline (stale/orphaned jobs are auto-failed)
    const runningJob = await findActiveJobReapingStale([
      "FULL_PIPELINE",
      "LEAD_DISCOVERY",
      "SCHEDULED_DISCOVERY",
    ]);
    if (runningJob) {
      return NextResponse.json(
        { error: "A discovery pipeline is already running", jobId: runningJob.id },
        { status: 409 }
      );
    }

    // Read daily discovery limit from settings (support both legacy and current keys)
    const [camelCaseLimit, legacyLimit] = await Promise.all([
      prisma.systemSetting.findUnique({
        where: { key: "dailyDiscoveryLimit" },
      }),
      prisma.systemSetting.findUnique({
        where: { key: "daily_discovery_limit" },
      }),
    ]);
    const parsedDailyLimit = parseInt(camelCaseLimit?.value || legacyLimit?.value || "50", 10);
    const dailyLimit = Number.isFinite(parsedDailyLimit) && parsedDailyLimit > 0
      ? parsedDailyLimit
      : 50;

    // Check today's discovered count
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const todayMetrics = await prisma.dailyMetrics.findUnique({
      where: { date: today },
    });
    const discoveredToday = todayMetrics?.leadsDiscovered || 0;

    if (discoveredToday >= dailyLimit) {
      return NextResponse.json(
        {
          error: "Daily discovery limit reached",
          discovered: discoveredToday,
          limit: dailyLimit,
        },
        { status: 429 }
      );
    }

    const remaining = dailyLimit - discoveredToday;

    // Get active ICP
    const icp = await prisma.icpDefinition.findFirst({
      where: { isActive: true },
    });
    if (!icp) {
      return NextResponse.json(
        { error: "No active ICP definition found" },
        { status: 400 }
      );
    }

    // Get admin user for attribution (or first admin)
    const adminUser = await prisma.user.findFirst({
      where: { role: "ADMIN", status: "ACTIVE" },
    });
    if (!adminUser) {
      return NextResponse.json(
        { error: "No active admin user found" },
        { status: 400 }
      );
    }

    // Create background job
    const job = await prisma.backgroundJob.create({
      data: {
        type: "SCHEDULED_DISCOVERY",
        status: "RUNNING",
        startedAt: new Date(),
        attempts: 1,
        maxAttempts: 1,
        payload: JSON.stringify({
          icpId: icp.id,
          icpName: icp.name,
          maxLeads: remaining,
          dailyLimit,
          discoveredToday,
          scheduled: true,
        }),
        result: JSON.stringify({
          phase: "SEARCHING",
          searched: 0,
          apolloEnriched: 0,
          deduplicated: 0,
          created: 0,
          scored: 0,
          qualified: 0,
          enriched: 0,
          companiesExpanded: 0,
          expandedPeopleFound: 0,
          expandedCreated: 0,
          expandedScored: 0,
          expandedQualified: 0,
          expandedEnriched: 0,
          crmSynced: 0,
          crmCreated: 0,
          crmUpdated: 0,
          errors: [],
          logs: [],
        }),
      },
    });

    const closeKeyResult = await resolveCloseApiKey();

    // Fire and forget
    waitUntil(runFullPipeline({
      icpId: icp.id,
      maxLeads: remaining,
      expandCompanies: true,
      expandTopN: 3,
      syncToClose: !!closeKeyResult.apiKey,
      userId: adminUser.id,
      jobId: job.id,
    }).catch(async (error) => {
      console.error("Scheduled discovery failed:", error);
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
      {
        jobId: job.id,
        message: "Scheduled discovery started",
        icpName: icp.name,
        maxLeads: remaining,
        dailyLimit,
        discoveredToday,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error("Error starting scheduled discovery:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
