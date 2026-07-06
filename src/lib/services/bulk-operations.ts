// ============================================================
// Bulk Operations Service
// Handles bulk enrichment and company expansion background jobs.
// Reuses functions from discovery.ts and apollo.ts.
// ============================================================

import { prisma } from "@/lib/prisma";
import {
  enrichSingleLead,
  deduplicateResults,
  createLeads,
  getSystemSetting,
  mapIcpToApolloParams,
} from "./discovery";
import type { EnrichmentFeatures } from "./enrichment-provider";
import {
  searchPeople,
  enrichPersonById,
  type ApolloPerson,
  type ApolloPersonSearchParams,
} from "./apollo";

// ============================================================
// Types
// ============================================================

interface LogEntry {
  ts: string;
  msg: string;
  type: "info" | "success" | "error" | "warn";
}

interface BulkEnrichProgress {
  phase: "ENRICHING" | "COMPLETE" | "FAILED";
  total: number;
  enriched: number;
  errors: Array<{ leadId?: string; message: string }>;
  logs: LogEntry[];
}

interface CompanyExpansionProgress {
  phase: "SEARCHING" | "DEDUPLICATING" | "CREATING" | "COMPLETE" | "FAILED";
  companiesTotal: number;
  companiesProcessed: number;
  peopleFound: number;
  duplicatesSkipped: number;
  leadsCreated: number;
  errors: Array<{ domain?: string; message: string }>;
  logs: LogEntry[];
}

interface BulkEnrichOptions {
  leadIds: string[];
  userId: string;
  jobId: string;
  enrichmentFeatures?: Partial<EnrichmentFeatures>;
}

interface CompanyExpansionOptions {
  domains: Array<{ domain: string; companyName: string }>;
  icpId: string;
  batchId: string;
  userId: string;
  jobId: string;
}

// ============================================================
// Concurrency Pool
// ============================================================

function parseConcurrency(
  rawValue: string | undefined,
  fallback: number,
  min = 1,
  max = 25
): number {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

function parseBooleanSetting(
  value: string | null | undefined,
  fallback: boolean
): boolean {
  if (value == null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return fallback;
  return ["1", "true", "yes", "on"].includes(normalized);
}

const CONCURRENCY = {
  // Keep this conservative by default to avoid API provider throttling.
  enrichment: parseConcurrency(process.env.BULK_ENRICH_CONCURRENCY, 6),
  expansion: parseConcurrency(process.env.EXPANSION_CONCURRENCY, 10),
};

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<
  Array<
    | { status: "fulfilled"; value: R; index: number }
    | { status: "rejected"; reason: unknown; index: number }
  >
> {
  const results: Array<
    | { status: "fulfilled"; value: R; index: number }
    | { status: "rejected"; reason: unknown; index: number }
  > = [];
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const i = nextIndex++;
      try {
        const value = await fn(items[i], i);
        results.push({ status: "fulfilled", value, index: i });
      } catch (reason) {
        results.push({ status: "rejected", reason, index: i });
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results.sort((a, b) => a.index - b.index);
}

// ============================================================
// Helpers
// ============================================================

function addLog(
  progress: { logs: LogEntry[] },
  msg: string,
  type: LogEntry["type"] = "info"
): void {
  progress.logs.push({ ts: new Date().toISOString(), msg, type });
}

async function updateJobProgress(
  jobId: string,
  progress: BulkEnrichProgress | CompanyExpansionProgress
): Promise<void> {
  const isComplete = progress.phase === "COMPLETE";
  const isFailed = progress.phase === "FAILED";

  await prisma.backgroundJob.update({
    where: { id: jobId },
    data: {
      status: isComplete ? "COMPLETED" : isFailed ? "FAILED" : "RUNNING",
      result: JSON.stringify(progress),
      ...(isComplete || isFailed ? { completedAt: new Date() } : {}),
      ...(isFailed && progress.errors.length > 0
        ? { error: progress.errors[progress.errors.length - 1].message }
        : {}),
    },
  });
}

// ============================================================
// Bulk Enrichment (concurrent — 10x throughput)
// ============================================================

export async function runBulkEnrichment(
  options: BulkEnrichOptions
): Promise<void> {
  const { leadIds, userId, jobId, enrichmentFeatures } = options;

  const progress: BulkEnrichProgress = {
    phase: "ENRICHING",
    total: leadIds.length,
    enriched: 0,
    errors: [],
    logs: [],
  };

  try {
    addLog(
      progress,
      `Bulk enrichment started for ${leadIds.length} leads (concurrency: ${CONCURRENCY.enrichment})`
    );
    await updateJobProgress(jobId, progress);

    // Load API keys once upfront
    const serperApiKey = await getSystemSetting("serperApiKey");
    if (!serperApiKey) throw new Error("Serper API key not configured");
    addLog(progress, "Loaded Serper API key");

    const anthropicApiKey = await getSystemSetting("anthropicApiKey");
    if (!anthropicApiKey) throw new Error("Anthropic API key not configured");
    addLog(progress, "Loaded Anthropic API key");

    const claudeModel =
      (await getSystemSetting("claudeModel")) || "claude-sonnet-4-20250514";
    addLog(progress, `Using Claude model: ${claudeModel}`);

    const effectiveEnrichmentFeatures: Partial<EnrichmentFeatures> = {
      webScraping:
        enrichmentFeatures?.webScraping ??
        parseBooleanSetting(await getSystemSetting("enrichmentWebScraping"), false),
      socialIntel:
        enrichmentFeatures?.socialIntel ??
        parseBooleanSetting(await getSystemSetting("enrichmentSocialIntel"), false),
      apifyIntel:
        enrichmentFeatures?.apifyIntel ??
        parseBooleanSetting(await getSystemSetting("apifyEnrichmentEnabled"), false),
      apifyActorId:
        enrichmentFeatures?.apifyActorId ||
        (await getSystemSetting("apifyEnrichmentActorId")) ||
        undefined,
    };

    if (effectiveEnrichmentFeatures.apifyIntel && !effectiveEnrichmentFeatures.apifyActorId) {
      addLog(progress, "Apify enrichment enabled but no actor ID configured — disabling Apify enrichment", "warn");
      effectiveEnrichmentFeatures.apifyIntel = false;
    }
    if (effectiveEnrichmentFeatures.apifyIntel) {
      addLog(progress, `Apify enrichment source enabled (${effectiveEnrichmentFeatures.apifyActorId})`);
    }
    await updateJobProgress(jobId, progress);

    // Pre-load ALL lead info upfront (1 query instead of N)
    const allLeads = await prisma.lead.findMany({
      where: { id: { in: leadIds } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        companyName: true,
        status: true,
      },
    });
    const leadsMap = new Map(allLeads.map((l) => [l.id, l]));
    addLog(progress, `Pre-loaded ${allLeads.length} leads for enrichment`);

    // Filter out already enriched/enriching leads
    const eligibleIds = leadIds.filter((id) => {
      const lead = leadsMap.get(id);
      if (!lead) return false;
      if (lead.status === "ENRICHED" || lead.status === "ENRICHING") {
        addLog(progress, `Skipping ${lead.firstName} ${lead.lastName} (${lead.companyName}) — status: ${lead.status}`, "warn");
        return false;
      }
      return true;
    });

    progress.total = eligibleIds.length;
    addLog(progress, `${eligibleIds.length} leads eligible for enrichment (${leadIds.length - eligibleIds.length} skipped)`);
    await updateJobProgress(jobId, progress);

    // Progress update throttle — only write to DB every 1.5s max
    let lastProgressUpdate = Date.now();
    const PROGRESS_THROTTLE_MS = 1500;

    const throttledProgressUpdate = async () => {
      const now = Date.now();
      if (now - lastProgressUpdate >= PROGRESS_THROTTLE_MS) {
        lastProgressUpdate = now;
        await updateJobProgress(jobId, progress);
      }
    };

    // Run enrichment with concurrency pool (25 parallel workers)
    await runPool(eligibleIds, CONCURRENCY.enrichment, async (leadId, i) => {
      const lead = leadsMap.get(leadId);
      if (!lead) return;

      const leadName = `${lead.firstName} ${lead.lastName}`;
      const companyName = lead.companyName;

      try {
        addLog(
          progress,
          `Enriching ${i + 1}/${eligibleIds.length}: ${leadName} (${companyName})...`
        );
        await throttledProgressUpdate();

        const { ambiguous } = await enrichSingleLead(
          leadId,
          userId,
          serperApiKey,
          anthropicApiKey,
          claudeModel,
          effectiveEnrichmentFeatures
        );

        if (ambiguous) {
          addLog(
            progress,
            `Disqualified during enrichment: ${companyName} — ambiguous identity (multiple businesses share this name)`,
            "warn"
          );
        } else {
          progress.enriched++;
          addLog(
            progress,
            `Enriched ${progress.enriched}/${eligibleIds.length}: ${leadName} (${companyName}) ✓`,
            "success"
          );
        }
        await throttledProgressUpdate();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Enrichment failed";
        progress.errors.push({ leadId, message });
        addLog(
          progress,
          `Error enriching ${leadName} (${companyName}): ${message}`,
          "error"
        );
        await throttledProgressUpdate();
      }
    });

    // Final update
    const successCount = progress.enriched;
    const errorCount = progress.errors.length;
    progress.phase = "COMPLETE";
    addLog(
      progress,
      `Bulk enrichment complete: ${successCount} enriched, ${errorCount} errors`,
      "success"
    );
    await updateJobProgress(jobId, progress);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Bulk enrichment failed";
    progress.phase = "FAILED";
    progress.errors.push({ message });
    addLog(progress, `Bulk enrichment failed: ${message}`, "error");
    await updateJobProgress(jobId, progress);
    throw error;
  }
}

// ============================================================
// Company Expansion
// ============================================================

export async function runCompanyExpansion(
  options: CompanyExpansionOptions
): Promise<void> {
  const { domains, icpId, batchId, userId, jobId } = options;

  const progress: CompanyExpansionProgress = {
    phase: "SEARCHING",
    companiesTotal: domains.length,
    companiesProcessed: 0,
    peopleFound: 0,
    duplicatesSkipped: 0,
    leadsCreated: 0,
    errors: [],
    logs: [],
  };

  try {
    addLog(progress, `Company expansion started for ${domains.length} companies`);
    await updateJobProgress(jobId, progress);

    // Load ICP for search params
    const icp = await prisma.icpDefinition.findUnique({
      where: { id: icpId },
    });
    if (!icp) throw new Error("ICP definition not found");
    addLog(progress, `Loaded ICP: "${icp.name}"`);

    // Build base Apollo params from ICP (titles, seniority, etc.)
    const baseParams = mapIcpToApolloParams(icp as Parameters<typeof mapIcpToApolloParams>[0]);
    addLog(progress, "Mapped ICP to Apollo search parameters");
    await updateJobProgress(jobId, progress);

    // Search each company domain
    const allPeople: ApolloPerson[] = [];

    for (let i = 0; i < domains.length; i++) {
      const { domain, companyName } = domains[i];

      try {
        addLog(progress, `Searching company ${i + 1}/${domains.length}: ${companyName} (${domain})...`);
        await updateJobProgress(jobId, progress);

        // Search Apollo with ICP params + this company's domain
        const searchParams: ApolloPersonSearchParams = {
          ...baseParams,
          q_organization_domains: [domain],
          per_page: 25, // Reasonable limit per company
          page: 1,
        };

        const response = await searchPeople(searchParams);
        const resultCount = response.people.length;
        addLog(
          progress,
          `Found ${resultCount} people at ${companyName}${response.total_entries > resultCount ? ` (${response.total_entries} total available)` : ""}`,
          resultCount > 0 ? "success" : "info"
        );

        // Enrich each person to get full contact data
        for (let j = 0; j < response.people.length; j++) {
          const result = response.people[j];
          try {
            const enriched = await enrichPersonById(result.id);
            if (enriched.person) {
              allPeople.push(enriched.person);
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : "Person enrichment failed";
            addLog(progress, `Failed to enrich person at ${companyName}: ${message}`, "warn");
          }
        }

        progress.companiesProcessed++;
        progress.peopleFound = allPeople.length;
        await updateJobProgress(jobId, progress);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Search failed";
        progress.errors.push({ domain, message });
        progress.companiesProcessed++;
        addLog(progress, `Error searching ${companyName} (${domain}): ${message}`, "error");
        await updateJobProgress(jobId, progress);
      }
    }

    addLog(progress, `Search complete: ${allPeople.length} people found across ${domains.length} companies`, "success");

    if (allPeople.length === 0) {
      addLog(progress, "No new people found — expansion complete", "warn");
      progress.phase = "COMPLETE";
      await updateJobProgress(jobId, progress);
      return;
    }

    // Deduplicate
    progress.phase = "DEDUPLICATING";
    addLog(progress, "Deduplicating against existing leads...");
    await updateJobProgress(jobId, progress);

    const newPeople = await deduplicateResults(allPeople);
    progress.duplicatesSkipped = allPeople.length - newPeople.length;
    addLog(
      progress,
      `Deduplication: ${progress.duplicatesSkipped} duplicates removed, ${newPeople.length} new contacts`,
      progress.duplicatesSkipped > 0 ? "info" : "success"
    );

    if (newPeople.length === 0) {
      addLog(progress, "All contacts already exist — expansion complete", "warn");
      progress.phase = "COMPLETE";
      await updateJobProgress(jobId, progress);
      return;
    }

    // Create leads
    progress.phase = "CREATING";
    addLog(progress, `Creating ${newPeople.length} lead records...`);
    await updateJobProgress(jobId, progress);

    const leadIds = await createLeads(newPeople, userId, batchId, "COMPANY_EXPANSION");
    progress.leadsCreated = leadIds.length;
    addLog(progress, `Created ${leadIds.length} new leads from company expansion`, "success");

    // Update batch lead count
    await prisma.batch.update({
      where: { id: batchId },
      data: { totalLeads: leadIds.length },
    });

    // Activity log
    await prisma.activity.create({
      data: {
        userId,
        type: "BULK_EXPAND_STARTED",
        title: `Company expansion: ${leadIds.length} new contacts from ${domains.length} companies`,
        description: `Found ${allPeople.length} people, ${progress.duplicatesSkipped} duplicates removed. ICP: ${icp.name}`,
        metadata: JSON.stringify({
          domains: domains.map((d) => d.domain),
          icpName: icp.name,
          batchId,
          jobId,
          peopleFound: allPeople.length,
          duplicatesSkipped: progress.duplicatesSkipped,
          leadsCreated: leadIds.length,
        }),
      },
    });

    // Complete
    progress.phase = "COMPLETE";
    addLog(
      progress,
      `Company expansion complete: ${domains.length} companies searched, ${allPeople.length} people found, ${progress.duplicatesSkipped} duplicates, ${leadIds.length} new leads created`,
      "success"
    );
    await updateJobProgress(jobId, progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Company expansion failed";
    progress.phase = "FAILED";
    progress.errors.push({ message });
    addLog(progress, `Company expansion failed: ${message}`, "error");
    await updateJobProgress(jobId, progress);
    throw error;
  }
}
