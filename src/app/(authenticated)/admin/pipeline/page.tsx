import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { PipelineMonitor } from "./pipeline-monitor";
import { PipelineControl } from "@/components/pipeline/pipeline-control";

interface PipelinePageProps {
  searchParams: Promise<{ jobId?: string }>;
}

export default async function PipelinePage({ searchParams }: PipelinePageProps) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const params = await searchParams;

  // Fetch ICPs for the pipeline control
  const icps = await prisma.icpDefinition.findMany({
    orderBy: { isActive: "desc" },
    select: {
      id: true,
      name: true,
      isActive: true,
      scoreThreshold: true,
    },
  });

  // Fetch recent pipeline jobs (all types)
  const recentJobs = await prisma.backgroundJob.findMany({
    where: {
      type: {
        in: [
          "FULL_PIPELINE",
          "LEAD_DISCOVERY",
          "BULK_ENRICH",
          "COMPANY_EXPANSION",
          "CLOSE_SYNC",
        ],
      },
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      type: true,
      status: true,
      startedAt: true,
      completedAt: true,
      createdAt: true,
      result: true,
    },
  });

  // Fetch pipeline default settings (sources + pipeline options)
  const pipelineSettings = await prisma.systemSetting.findMany({
    where: {
      key: {
        in: [
          "enrichmentWebScraping",
          "enrichmentSocialIntel",
          "apifyDiscoveryEnabled",
          "apifyDiscoveryActorId",
          "apifyEnrichmentEnabled",
          "apifyEnrichmentActorId",
          "pipelineAutoSaveDefaults",
          "pipelineDefaultMaxLeads",
          "pipelineDefaultExpandCompanies",
          "pipelineDefaultExpandTopN",
          "pipelineDefaultSyncToClose",
        ],
      },
    },
  });
  const settingsMap: Record<string, string> = {};
  for (const s of pipelineSettings) {
    settingsMap[s.key] = s.value;
  }

  // Check if any pipeline is currently running
  const isRunning = recentJobs.some(
    (j) => j.status === "RUNNING" || j.status === "QUEUED"
  );

  // Pick target: explicit jobId > currently running > most recent
  const targetJobId =
    params.jobId ||
    recentJobs.find((j) => j.status === "RUNNING")?.id ||
    recentJobs[0]?.id ||
    null;

  // Get initial job data
  let initialJob = null;
  if (targetJobId) {
    const job = await prisma.backgroundJob.findUnique({
      where: { id: targetJobId },
    });
    if (job) {
      initialJob = {
        jobId: job.id,
        type: job.type,
        status: job.status,
        progress: job.result ? JSON.parse(job.result) : null,
        error: job.error,
        startedAt: job.startedAt?.toISOString() || null,
        completedAt: job.completedAt?.toISOString() || null,
      };
    }
  }

  return (
    <div className="space-y-6">
      {/* Pipeline Control */}
      <PipelineControl icps={icps} isRunning={isRunning} initialSettings={settingsMap} />

      {/* Pipeline Monitor */}
      <PipelineMonitor
        initialJob={initialJob}
        recentJobs={recentJobs.map((j) => ({
          id: j.id,
          type: j.type,
          status: j.status,
          startedAt: j.startedAt?.toISOString() || null,
          completedAt: j.completedAt?.toISOString() || null,
          createdAt: j.createdAt.toISOString(),
          phase: j.result ? JSON.parse(j.result).phase : null,
        }))}
      />
    </div>
  );
}
