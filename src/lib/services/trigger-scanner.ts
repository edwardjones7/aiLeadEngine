// ============================================================
// Trigger Event Scanner
// Scans for trigger events using Serper + Claude, matches to
// existing leads, and updates scores accordingly.
// ============================================================

import { prisma } from "@/lib/prisma";
import { searchTriggerEvents } from "./serper";
import { detectTriggers, type TriggerEvent as ClaudeTriggerEvent } from "./claude";

// ============================================================
// Types
// ============================================================

interface LogEntry {
  ts: string;
  msg: string;
  type: "info" | "success" | "error" | "warn";
}

type ScanPhase =
  | "LOADING_CONFIGS"
  | "SEARCHING"
  | "ANALYZING"
  | "DEDUPLICATING"
  | "MATCHING_LEADS"
  | "COMPLETE"
  | "FAILED";

export interface TriggerScanProgress {
  phase: ScanPhase;
  configsTotal: number;
  configsProcessed: number;
  queriesRun: number;
  eventsDetected: number;
  eventsNew: number;
  leadsMatched: number;
  leadsUpdated: number;
  errors: Array<{ configId?: string; message: string }>;
  logs: LogEntry[];
}

export interface TriggerScanResult {
  totalConfigs: number;
  totalQueries: number;
  totalEventsDetected: number;
  totalNewEvents: number;
  totalLeadsMatched: number;
  totalLeadsUpdated: number;
  errors: TriggerScanProgress["errors"];
  durationMs: number;
}

// ============================================================
// Helpers
// ============================================================

function addLog(progress: TriggerScanProgress, msg: string, type: LogEntry["type"] = "info"): void {
  progress.logs.push({ ts: new Date().toISOString(), msg, type });
}

async function updateJobProgress(jobId: string, progress: TriggerScanProgress): Promise<void> {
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

function safeParseArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ============================================================
// Main Scanner
// ============================================================

export async function runTriggerScan(jobId: string): Promise<TriggerScanResult> {
  const startTime = Date.now();

  const progress: TriggerScanProgress = {
    phase: "LOADING_CONFIGS",
    configsTotal: 0,
    configsProcessed: 0,
    queriesRun: 0,
    eventsDetected: 0,
    eventsNew: 0,
    leadsMatched: 0,
    leadsUpdated: 0,
    errors: [],
    logs: [],
  };

  // Mark job as running
  await prisma.backgroundJob.update({
    where: { id: jobId },
    data: { status: "RUNNING", startedAt: new Date() },
  });

  try {
    // ----------------------------------------------------------
    // 1. Load active trigger configs
    // ----------------------------------------------------------
    addLog(progress, "Loading active trigger configurations...");
    await updateJobProgress(jobId, progress);

    const configs = await prisma.triggerConfig.findMany({
      where: { isActive: true },
    });

    if (configs.length === 0) {
      addLog(progress, "No active trigger configs found", "warn");
      progress.phase = "COMPLETE";
      await updateJobProgress(jobId, progress);
      return buildResult(progress, startTime);
    }

    progress.configsTotal = configs.length;
    addLog(progress, `Found ${configs.length} active trigger config(s)`, "success");

    // ----------------------------------------------------------
    // 2. For each config: search + analyze
    // ----------------------------------------------------------
    progress.phase = "SEARCHING";
    await updateJobProgress(jobId, progress);

    for (const config of configs) {
      try {
        const queries = safeParseArray(config.searchQueries);
        const keywords = safeParseArray(config.keywords);

        if (queries.length === 0) {
          addLog(progress, `Config "${config.name}" has no search queries, skipping`, "warn");
          progress.configsProcessed++;
          continue;
        }

        addLog(progress, `Scanning: ${config.name} (${queries.length} queries)`);
        await updateJobProgress(jobId, progress);

        // Search via Serper
        const searchResults = await searchTriggerEvents(queries, { num: 10 });
        progress.queriesRun += searchResults.length;

        // Format results for Claude analysis
        const formattedResults = searchResults.map((r) => ({
          query: r.query,
          results: r.results.organic
            .map((o, i) => `${i + 1}. ${o.title}\n   ${o.link}\n   ${o.snippet || ""}`)
            .join("\n"),
        }));

        // Skip if no search results
        const totalResults = searchResults.reduce(
          (sum, r) => sum + (r.results.organic?.length || 0),
          0
        );
        if (totalResults === 0) {
          addLog(progress, `No search results for "${config.name}"`, "warn");
          progress.configsProcessed++;
          continue;
        }

        // Analyze with Claude
        progress.phase = "ANALYZING";
        await updateJobProgress(jobId, progress);

        const detection = await detectTriggers(
          {
            name: config.name,
            type: config.type,
            keywords,
            scoreBoost: config.scoreBoost,
          },
          formattedResults
        );

        const events = detection.events || [];
        progress.eventsDetected += events.length;

        addLog(
          progress,
          `${config.name}: ${events.length} event(s) detected from ${totalResults} results`,
          events.length > 0 ? "success" : "info"
        );

        // ----------------------------------------------------------
        // 3. Deduplicate against existing events
        // ----------------------------------------------------------
        progress.phase = "DEDUPLICATING";

        const newEvents: ClaudeTriggerEvent[] = [];
        for (const event of events) {
          // Check for duplicate by company + event type + title
          const existing = await prisma.triggerEvent.findFirst({
            where: {
              configId: config.id,
              companyName: event.companyName,
              eventType: event.eventType,
              eventTitle: event.eventTitle,
            },
          });
          if (!existing) {
            newEvents.push(event);
          }
        }

        progress.eventsNew += newEvents.length;

        if (newEvents.length < events.length) {
          addLog(
            progress,
            `${events.length - newEvents.length} duplicate event(s) filtered out`
          );
        }

        // ----------------------------------------------------------
        // 4. Create TriggerEvent records + match leads
        // ----------------------------------------------------------
        progress.phase = "MATCHING_LEADS";
        await updateJobProgress(jobId, progress);

        for (const event of newEvents) {
          // Create trigger event record
          const triggerEvent = await prisma.triggerEvent.create({
            data: {
              configId: config.id,
              companyName: event.companyName,
              companyDomain: event.companyDomain || null,
              eventType: event.eventType,
              eventTitle: event.eventTitle,
              eventSummary: event.eventSummary,
              eventDate: event.eventDate ? new Date(event.eventDate) : null,
              sourceUrl: event.sourceUrl || null,
              rawData: JSON.stringify(event),
            },
          });

          // Try to match to existing leads by company domain or name
          if (event.companyDomain) {
            const matchedLeads = await prisma.lead.findMany({
              where: {
                companyDomain: event.companyDomain,
                status: { notIn: ["ARCHIVED", "REJECTED", "DISQUALIFIED"] },
              },
            });

            if (matchedLeads.length > 0) {
              progress.leadsMatched += matchedLeads.length;

              for (const lead of matchedLeads) {
                // Apply score boost
                const currentScore = lead.icpScore || 0;
                const newScore = Math.min(100, currentScore + config.scoreBoost);

                // Merge trigger event into existing triggers
                let existingTriggers: unknown[] = [];
                try {
                  existingTriggers = lead.triggerEvents
                    ? JSON.parse(lead.triggerEvents)
                    : [];
                } catch { /* ignore */ }

                const updatedTriggers = [
                  ...existingTriggers,
                  {
                    type: event.eventType,
                    title: event.eventTitle,
                    summary: event.eventSummary,
                    date: event.eventDate,
                    sourceUrl: event.sourceUrl,
                    detectedAt: new Date().toISOString(),
                  },
                ];

                // Update timing to at least "warm" if trigger detected
                let timingScore = lead.timingScore;
                if (!timingScore || timingScore === "nurture") {
                  timingScore = "warm";
                }
                // Hot triggers boost to hot
                if (config.priority === "hot") {
                  timingScore = "hot";
                }

                await prisma.lead.update({
                  where: { id: lead.id },
                  data: {
                    icpScore: newScore,
                    triggerEvents: JSON.stringify(updatedTriggers),
                    timingScore,
                  },
                });

                // Log activity
                await prisma.activity.create({
                  data: {
                    leadId: lead.id,
                    type: "TRIGGER_DETECTED",
                    title: `Trigger: ${event.eventTitle}`,
                    description: `${config.name} — ${event.eventSummary}. Score boosted by ${config.scoreBoost} (${currentScore} → ${newScore}).`,
                    metadata: JSON.stringify({
                      triggerId: triggerEvent.id,
                      configId: config.id,
                      eventType: event.eventType,
                      scoreBoost: config.scoreBoost,
                      previousScore: currentScore,
                      newScore,
                    }),
                  },
                });

                progress.leadsUpdated++;
              }

              // Mark trigger event as processed
              await prisma.triggerEvent.update({
                where: { id: triggerEvent.id },
                data: {
                  processed: true,
                  leadId: matchedLeads[0].id,
                },
              });

              addLog(
                progress,
                `Matched "${event.companyName}" trigger to ${matchedLeads.length} lead(s), +${config.scoreBoost} score boost`,
                "success"
              );
            }
          }
        }

        progress.configsProcessed++;
        await updateJobProgress(jobId, progress);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        progress.errors.push({ configId: config.id, message });
        addLog(progress, `Error processing "${config.name}": ${message}`, "error");
        progress.configsProcessed++;
        await updateJobProgress(jobId, progress);
      }
    }

    // ----------------------------------------------------------
    // 5. Complete
    // ----------------------------------------------------------
    progress.phase = "COMPLETE";
    addLog(
      progress,
      `Scan complete: ${progress.eventsNew} new events, ${progress.leadsUpdated} leads updated`,
      "success"
    );
    await updateJobProgress(jobId, progress);

    return buildResult(progress, startTime);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    progress.phase = "FAILED";
    progress.errors.push({ message });
    addLog(progress, `Trigger scan failed: ${message}`, "error");
    await updateJobProgress(jobId, progress);
    return buildResult(progress, startTime);
  }
}

// ============================================================
// Result Builder
// ============================================================

function buildResult(progress: TriggerScanProgress, startTime: number): TriggerScanResult {
  return {
    totalConfigs: progress.configsTotal,
    totalQueries: progress.queriesRun,
    totalEventsDetected: progress.eventsDetected,
    totalNewEvents: progress.eventsNew,
    totalLeadsMatched: progress.leadsMatched,
    totalLeadsUpdated: progress.leadsUpdated,
    errors: progress.errors,
    durationMs: Date.now() - startTime,
  };
}
