import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { runBulkEnrichment } from "@/lib/services/bulk-operations";
import { findActiveJobReapingStale } from "@/lib/services/job-reaper";
import { waitUntil } from "@vercel/functions";

// Vercel serverless function timeout — bulk enrichment needs up to 10 min
// Capped at the Hobby plan ceiling (300s). Raising this above 300 fails the
// deploy with invalid_max_duration; Pro allows up to 800.
export const maxDuration = 300;

const bulkEnrichSchema = z.object({
  ids: z
    .array(z.string())
    .min(1, "At least one lead ID required"),
  enrichmentWebScraping: z.boolean().optional(),
  enrichmentSocialIntel: z.boolean().optional(),
  apifyEnrichmentEnabled: z.boolean().optional(),
  apifyEnrichmentActorId: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = bulkEnrichSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { ids } = parsed.data;

    // Check for already-running bulk enrich job (stale/orphaned jobs are auto-failed)
    const runningJob = await findActiveJobReapingStale(["BULK_ENRICH"]);
    if (runningJob) {
      return NextResponse.json(
        {
          error: "A bulk enrichment job is already running",
          jobId: runningJob.id,
        },
        { status: 409 }
      );
    }

    // Load selected leads and split into enrichable vs already-enriched
    const leads = await prisma.lead.findMany({
      where: {
        id: { in: ids },
        status: { in: ["DISCOVERED", "QUALIFIED", "ENRICHED", "ENRICHING"] },
        ...(session.user.role === "MEMBER"
          ? { assignedToId: session.user.id }
          : {}),
      },
      select: { id: true, status: true },
    });

    if (leads.length === 0) {
      return NextResponse.json(
        {
          error:
            "No enrichable leads found. Leads must be in Discovered or Qualified status.",
        },
        { status: 400 }
      );
    }

    const enrichable = leads.filter(
      (l) => l.status === "DISCOVERED" || l.status === "QUALIFIED"
    );
    const skipped = leads.length - enrichable.length;

    if (enrichable.length === 0) {
      return NextResponse.json(
        {
          error:
            "All selected leads are already enriched or currently enriching.",
          skipped,
        },
        { status: 400 }
      );
    }

    const leadIds = enrichable.map((l) => l.id);

    // Create background job
    const job = await prisma.backgroundJob.create({
      data: {
        type: "BULK_ENRICH",
        status: "RUNNING",
        startedAt: new Date(),
        attempts: 1,
        maxAttempts: 1,
        payload: JSON.stringify({
          leadIds,
          userId: session.user.id,
        }),
        result: JSON.stringify({
          phase: "ENRICHING",
          total: leadIds.length,
          enriched: 0,
          errors: [],
          logs: [],
        }),
      },
    });

    // Fire and forget
    waitUntil(runBulkEnrichment({
      leadIds,
      userId: session.user.id,
      jobId: job.id,
      enrichmentFeatures: {
        webScraping: parsed.data.enrichmentWebScraping ?? false,
        socialIntel: parsed.data.enrichmentSocialIntel ?? false,
        apifyIntel: parsed.data.apifyEnrichmentEnabled ?? false,
        apifyActorId: parsed.data.apifyEnrichmentActorId || undefined,
      },
    }).catch(async (error) => {
      console.error("Bulk enrichment failed:", error);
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
        message: "Bulk enrichment started",
        leadCount: leadIds.length,
        skipped,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error("Error starting bulk enrichment:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
