import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { runFullPipeline } from "@/lib/services/pipeline";
import { findActiveJobReapingStale } from "@/lib/services/job-reaper";
import { waitUntil } from "@vercel/functions";

// Vercel serverless function timeout — full pipeline needs up to 15 min
// Capped at the Hobby plan ceiling (300s). Raising this above 300 fails the
// deploy with invalid_max_duration; Pro allows up to 800.
export const maxDuration = 300;

const pipelineSchema = z.object({
  icpId: z.string().optional(),
  maxLeads: z.number().int().min(1).max(500).optional(),
  expandCompanies: z.boolean().optional(),
  expandTopN: z.number().int().min(1).max(20).optional(),
  syncToClose: z.boolean().optional(),
  enrichmentWebScraping: z.boolean().optional(),
  enrichmentSocialIntel: z.boolean().optional(),
  apifyDiscoveryEnabled: z.boolean().optional(),
  apifyDiscoveryActorId: z.string().optional(),
  apifyEnrichmentEnabled: z.boolean().optional(),
  apifyEnrichmentActorId: z.string().optional(),
});

// ============================================================
// POST /api/pipeline/run — Start the full SDR pipeline
// ============================================================

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = pipelineSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Check for already-running pipeline job (stale/orphaned jobs are auto-failed)
    const runningJob = await findActiveJobReapingStale(["FULL_PIPELINE"]);
    if (runningJob) {
      return NextResponse.json(
        { error: "A pipeline is already running", jobId: runningJob.id },
        { status: 409 }
      );
    }

    // Also check for running discovery (avoid conflicts)
    const runningDiscovery = await findActiveJobReapingStale([
      "LEAD_DISCOVERY",
      "SCHEDULED_DISCOVERY",
    ]);
    if (runningDiscovery) {
      return NextResponse.json(
        { error: "A discovery pipeline is already running", jobId: runningDiscovery.id },
        { status: 409 }
      );
    }

    // Verify active ICP exists
    const icpCheck = parsed.data.icpId
      ? await prisma.icpDefinition.findUnique({ where: { id: parsed.data.icpId } })
      : await prisma.icpDefinition.findFirst({ where: { isActive: true } });

    if (!icpCheck) {
      return NextResponse.json(
        { error: "No active ICP definition found. Configure one in Admin → ICP Config." },
        { status: 400 }
      );
    }

    // Verify at least one discovery source is configured (Apollo OR Apify Google Maps).
    const apolloKey =
      process.env.APOLLO_API_KEY ||
      (
        await prisma.systemSetting.findUnique({
          where: { key: "apolloApiKey" },
          select: { value: true },
        })
      )?.value;

    const apifyToken =
      process.env.APIFY_API_TOKEN ||
      (
        await prisma.systemSetting.findUnique({
          where: { key: "apifyApiKey" },
          select: { value: true },
        })
      )?.value;
    const [apifyEnabledSetting, apifyActorSetting] = await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: "apifyDiscoveryEnabled" }, select: { value: true } }),
      prisma.systemSetting.findUnique({ where: { key: "apifyDiscoveryActorId" }, select: { value: true } }),
    ]);
    const apifyDiscoveryReady =
      !!apifyToken &&
      ["1", "true", "yes", "on"].includes((apifyEnabledSetting?.value || "").trim().toLowerCase()) &&
      !!apifyActorSetting?.value?.trim();

    if (!apolloKey && !apifyDiscoveryReady) {
      return NextResponse.json(
        { error: "No discovery source configured. Add an Apollo API key, or enable Apify discovery with an actor ID in Settings." },
        { status: 400 }
      );
    }

    // Create BackgroundJob record
    const job = await prisma.backgroundJob.create({
      data: {
        type: "FULL_PIPELINE",
        status: "RUNNING",
        startedAt: new Date(),
        attempts: 1,
        maxAttempts: 1,
        payload: JSON.stringify({
          icpId: icpCheck.id,
          icpName: icpCheck.name,
          maxLeads: parsed.data.maxLeads,
          expandCompanies: parsed.data.expandCompanies,
          expandTopN: parsed.data.expandTopN,
          syncToClose: parsed.data.syncToClose,
          userId: session.user.id,
          apifyDiscoveryEnabled: parsed.data.apifyDiscoveryEnabled,
          apifyDiscoveryActorId: parsed.data.apifyDiscoveryActorId,
          apifyEnrichmentEnabled: parsed.data.apifyEnrichmentEnabled,
          apifyEnrichmentActorId: parsed.data.apifyEnrichmentActorId,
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

    // Fire and forget
    waitUntil(runFullPipeline({
      icpId: icpCheck.id,
      maxLeads: parsed.data.maxLeads,
      expandCompanies: parsed.data.expandCompanies,
      expandTopN: parsed.data.expandTopN,
      syncToClose: parsed.data.syncToClose,
      userId: session.user.id,
      jobId: job.id,
      enrichmentFeatures: {
        webScraping: parsed.data.enrichmentWebScraping ?? false,
        socialIntel: parsed.data.enrichmentSocialIntel ?? false,
        apifyIntel: parsed.data.apifyEnrichmentEnabled ?? false,
        apifyActorId: parsed.data.apifyEnrichmentActorId || undefined,
      },
      apifyDiscoveryEnabled: parsed.data.apifyDiscoveryEnabled,
      apifyDiscoveryActorId: parsed.data.apifyDiscoveryActorId || undefined,
    }).catch(async (error) => {
      console.error("Full pipeline failed:", error);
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
        message: "Full SDR pipeline started",
        icpName: icpCheck.name,
        config: {
          maxLeads: parsed.data.maxLeads || 50,
          expandCompanies: parsed.data.expandCompanies ?? true,
          expandTopN: parsed.data.expandTopN || 5,
          syncToClose: parsed.data.syncToClose ?? true,
        },
      },
      { status: 202 }
    );
  } catch (error) {
    console.error("Error starting pipeline:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}

// ============================================================
// GET /api/pipeline/run?jobId=xxx — Poll pipeline progress
// ============================================================

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const jobId = searchParams.get("jobId");
    const safeParse = (value: string | null) => {
      if (!value) return null;
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    };

    if (!jobId) {
      // Return the most recent pipeline job
      const latestJob = await prisma.backgroundJob.findFirst({
        where: { type: { in: ["FULL_PIPELINE", "LEAD_DISCOVERY"] } },
        orderBy: { createdAt: "desc" },
      });
      if (!latestJob) {
        return NextResponse.json({ error: "No pipeline jobs found" }, { status: 404 });
      }
      return NextResponse.json({
        jobId: latestJob.id,
        type: latestJob.type,
        status: latestJob.status,
        progress: safeParse(latestJob.result),
        error: latestJob.error,
        startedAt: latestJob.startedAt,
        completedAt: latestJob.completedAt,
      });
    }

    const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    return NextResponse.json({
      jobId: job.id,
      type: job.type,
      status: job.status,
      progress: safeParse(job.result),
      error: job.error,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
    });
  } catch (error) {
    console.error("Error fetching pipeline job:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
