import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { runCompanyExpansion } from "@/lib/services/bulk-operations";
import { findActiveJobReapingStale } from "@/lib/services/job-reaper";
import { waitUntil } from "@vercel/functions";

// Vercel serverless function timeout — expansion needs up to 10 min
// Capped at the Hobby plan ceiling (300s). Raising this above 300 fails the
// deploy with invalid_max_duration; Pro allows up to 800.
export const maxDuration = 300;

const bulkExpandSchema = z.object({
  ids: z
    .array(z.string())
    .min(1, "At least one lead ID required"),
  icpId: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = bulkExpandSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { ids, icpId } = parsed.data;

    // Check for already-running expansion job (stale/orphaned jobs are auto-failed)
    const runningJob = await findActiveJobReapingStale(["COMPANY_EXPANSION"]);
    if (runningJob) {
      return NextResponse.json(
        {
          error: "A company expansion job is already running",
          jobId: runningJob.id,
        },
        { status: 409 }
      );
    }

    // Fetch leads to extract unique company domains
    const leads = await prisma.lead.findMany({
      where: {
        id: { in: ids },
        ...(session.user.role === "MEMBER"
          ? { assignedToId: session.user.id }
          : {}),
      },
      select: { id: true, companyDomain: true, companyName: true },
    });

    // Collect unique domains
    const domainMap = new Map<string, string>(); // domain -> companyName
    for (const lead of leads) {
      if (lead.companyDomain && !domainMap.has(lead.companyDomain)) {
        domainMap.set(lead.companyDomain, lead.companyName);
      }
    }

    if (domainMap.size === 0) {
      return NextResponse.json(
        { error: "No company domains found in selected leads" },
        { status: 400 }
      );
    }

    // Get ICP
    const icp = icpId
      ? await prisma.icpDefinition.findUnique({ where: { id: icpId } })
      : await prisma.icpDefinition.findFirst({ where: { isActive: true } });

    if (!icp) {
      return NextResponse.json(
        { error: "No active ICP definition found" },
        { status: 400 }
      );
    }

    // Create batch
    const batch = await prisma.batch.create({
      data: {
        name: `Company Expansion — ${new Date().toLocaleString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        })}`,
        type: "COMPANY_EXPANSION",
        icpId: icp.id,
        icpName: icp.name,
        source: "COMPANY_EXPANSION",
        createdById: session.user.id,
        metadata: JSON.stringify({
          domains: Object.fromEntries(domainMap),
          sourceLeadIds: ids,
        }),
      },
    });

    const domains = Array.from(domainMap.entries()).map(([domain, name]) => ({
      domain,
      companyName: name,
    }));

    // Create background job
    const job = await prisma.backgroundJob.create({
      data: {
        type: "COMPANY_EXPANSION",
        status: "RUNNING",
        startedAt: new Date(),
        attempts: 1,
        maxAttempts: 1,
        payload: JSON.stringify({
          domains,
          icpId: icp.id,
          batchId: batch.id,
          userId: session.user.id,
        }),
        result: JSON.stringify({
          phase: "SEARCHING",
          companiesTotal: domains.length,
          companiesProcessed: 0,
          peopleFound: 0,
          duplicatesSkipped: 0,
          leadsCreated: 0,
          errors: [],
          logs: [],
        }),
      },
    });

    // Update batch with jobId
    await prisma.batch.update({
      where: { id: batch.id },
      data: { jobId: job.id },
    });

    // Fire and forget
    waitUntil(runCompanyExpansion({
      domains,
      icpId: icp.id,
      batchId: batch.id,
      userId: session.user.id,
      jobId: job.id,
    }).catch(async (error) => {
      console.error("Company expansion failed:", error);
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
        message: "Company expansion started",
        companyCount: domains.length,
        batchId: batch.id,
        batchName: batch.name,
      },
      { status: 202 }
    );
  } catch (error) {
    console.error("Error starting company expansion:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
