"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import {
  Zap,
  Sparkles,
  Building2,
  ArrowRightLeft,
  Radar,
  ExternalLink,
  Loader2,
  Clock,
  Timer,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

// ============================================================
// Types
// ============================================================

interface LogEntry {
  ts: string;
  msg: string;
  type: "info" | "success" | "error" | "warn";
}

interface JobProgress {
  phase: string;
  // Bulk enrich
  total?: number;
  enriched?: number;
  // Company expansion
  companiesTotal?: number;
  companiesProcessed?: number;
  peopleFound?: number;
  leadsCreated?: number;
  // Close sync
  synced?: number;
  // Full pipeline / discovery
  searched?: number;
  created?: number;
  scored?: number;
  qualified?: number;
  apolloEnriched?: number;
  companiesExpanded?: number;
  expandedCreated?: number;
  expandedEnriched?: number;
  crmSynced?: number;
  // Trigger scan
  configsTotal?: number;
  configsProcessed?: number;
  queriesRun?: number;
  eventsDetected?: number;
  eventsNew?: number;
  leadsMatched?: number;
  leadsUpdated?: number;
  // Reverse sync
  checked?: number;
  updated?: number;
  statusChanges?: number;
  statusUpdated?: number;
  repliesDetected?: number;
  // Common
  errors: Array<{ message?: string }>;
  logs?: LogEntry[];
}

interface ActiveJob {
  id: string;
  type: string;
  status: string;
  progress: JobProgress | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

// ============================================================
// Rate / ETA tracking per job
// ============================================================

interface RateSnapshot {
  done: number;
  timestamp: number;
}

interface JobRateTracker {
  // Sliding window of recent snapshots for rate calculation
  snapshots: RateSnapshot[];
  // Computed values
  rate: number; // items/sec (smoothed)
  etaMs: number; // ms remaining
}

function getDoneCount(type: string, progress: JobProgress | null): { done: number; total: number } {
  if (!progress) return { done: 0, total: 0 };

  switch (type) {
    case "BULK_ENRICH":
      return { done: progress.enriched || 0, total: progress.total || 0 };
    case "COMPANY_EXPANSION":
      return { done: progress.companiesProcessed || 0, total: progress.companiesTotal || 0 };
    case "CLOSE_SYNC":
    case "CLOSE_REVERSE_SYNC":
      return {
        done: progress.checked || progress.synced || 0,
        total: progress.total || 0,
      };
    case "TRIGGER_SCAN":
      return { done: progress.configsProcessed || 0, total: progress.configsTotal || 0 };
    case "FULL_PIPELINE":
    case "LEAD_DISCOVERY":
    case "SCHEDULED_DISCOVERY": {
      // For pipelines, use phase progress as a pseudo count (0-100)
      const phase = progress.phase || "SEARCHING";
      const pct = PIPELINE_PHASES[phase] ?? 5;
      return { done: pct, total: 100 };
    }
    default:
      return { done: 0, total: 0 };
  }
}

function computeEta(
  tracker: JobRateTracker,
  done: number,
  total: number,
  startedAt: string | null,
): { rate: number; etaMs: number } {
  const remaining = total - done;
  if (remaining <= 0 || done === 0) return { rate: 0, etaMs: 0 };

  // Method 1: Overall average from start time
  let overallRate = 0;
  if (startedAt && done > 0) {
    const elapsedMs = Date.now() - new Date(startedAt).getTime();
    if (elapsedMs > 0) {
      overallRate = done / (elapsedMs / 1000);
    }
  }

  // Method 2: Recent rate from sliding window (last 60s of snapshots)
  let recentRate = 0;
  const snaps = tracker.snapshots;
  if (snaps.length >= 2) {
    // Compare oldest snapshot in window to latest
    const oldest = snaps[0];
    const newest = snaps[snaps.length - 1];
    const dt = (newest.timestamp - oldest.timestamp) / 1000;
    const dd = newest.done - oldest.done;
    if (dt > 0 && dd > 0) {
      recentRate = dd / dt;
    }
  }

  // Blend: prefer recent rate if available, fallback to overall
  const rate = recentRate > 0 ? recentRate * 0.7 + overallRate * 0.3 : overallRate;
  const etaMs = rate > 0 ? (remaining / rate) * 1000 : 0;

  return { rate, etaMs };
}

// ============================================================
// Helpers
// ============================================================

const JOB_TYPE_LABELS: Record<string, string> = {
  BULK_ENRICH: "Bulk Enrichment",
  COMPANY_EXPANSION: "Company Expansion",
  CLOSE_SYNC: "Close CRM Sync",
  FULL_PIPELINE: "Full Pipeline",
  LEAD_DISCOVERY: "Lead Discovery",
  TRIGGER_SCAN: "Trigger Scan",
  SCHEDULED_DISCOVERY: "Scheduled Discovery",
  CLOSE_REVERSE_SYNC: "Close Reverse Sync",
};

const JOB_TYPE_ICONS: Record<string, typeof Sparkles> = {
  BULK_ENRICH: Sparkles,
  COMPANY_EXPANSION: Building2,
  CLOSE_SYNC: ArrowRightLeft,
  FULL_PIPELINE: Radar,
  LEAD_DISCOVERY: Radar,
  TRIGGER_SCAN: Zap,
  SCHEDULED_DISCOVERY: Radar,
  CLOSE_REVERSE_SYNC: ArrowRightLeft,
};

const PIPELINE_PHASES: Record<string, number> = {
  SEARCHING: 5,
  ENRICHING_APOLLO: 15,
  DEDUPLICATING: 20,
  CREATING: 22,
  CREATING_LEADS: 22,
  SCORING: 35,
  ENRICHING: 55,
  EXPANDING: 65,
  SCORING_EXPANDED: 72,
  ENRICHING_EXPANDED: 82,
  SYNCING_CRM: 92,
  COMPLETE: 100,
  FAILED: 100,
};

function getProgressInfo(type: string, progress: JobProgress | null): { pct: number; label: string } {
  if (!progress) return { pct: 0, label: "Starting..." };

  switch (type) {
    case "BULK_ENRICH": {
      const total = progress.total || 0;
      const done = progress.enriched || 0;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      return { pct, label: `${done} / ${total} leads enriched` };
    }
    case "COMPANY_EXPANSION": {
      const total = progress.companiesTotal || 0;
      const done = progress.companiesProcessed || 0;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      const extra = progress.leadsCreated ? ` — ${progress.leadsCreated} leads created` : "";
      return { pct, label: `${done} / ${total} companies searched${extra}` };
    }
    case "CLOSE_SYNC": {
      const total = progress.total || 0;
      const done = progress.synced || 0;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      return { pct, label: `${done} / ${total} leads synced` };
    }
    case "FULL_PIPELINE":
    case "LEAD_DISCOVERY":
    case "SCHEDULED_DISCOVERY": {
      const phase = progress.phase || "SEARCHING";
      const pct = PIPELINE_PHASES[phase] ?? 10;
      const phaseLabel = phase.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
      return { pct, label: phaseLabel };
    }
    case "TRIGGER_SCAN": {
      const total = progress.configsTotal || 0;
      const done = progress.configsProcessed || 0;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      const extra = progress.eventsNew ? ` — ${progress.eventsNew} new events` : "";
      return { pct, label: `${done} / ${total} configs scanned${extra}` };
    }
    case "CLOSE_REVERSE_SYNC": {
      const total = progress.total || 0;
      const done = progress.checked || progress.synced || 0;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      const extra = progress.updated ? ` — ${progress.updated} updated` : "";
      return { pct, label: `${done} / ${total} leads checked${extra}` };
    }
    default:
      return { pct: 0, label: progress.phase || "Running..." };
  }
}

function formatElapsed(startedAt: string | null): string {
  if (!startedAt) return "";
  const ms = Date.now() - new Date(startedAt).getTime();
  return formatDuration(ms);
}

function formatDuration(ms: number): string {
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  if (mins < 60) return `${mins}m ${remSecs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

function formatEta(etaMs: number): string {
  if (etaMs <= 0) return "";
  if (etaMs < 60_000) return "< 1m remaining";
  const mins = Math.round(etaMs / 60_000);
  if (mins < 60) return `~${mins}m remaining`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (remMins === 0) return `~${hrs}h remaining`;
  return `~${hrs}h ${remMins}m remaining`;
}

function formatRate(rate: number, type: string): string {
  if (rate <= 0) return "";
  // For pipeline pseudo-progress, don't show rate
  if (["FULL_PIPELINE", "LEAD_DISCOVERY", "SCHEDULED_DISCOVERY"].includes(type)) return "";

  if (rate >= 1) return `${rate.toFixed(1)}/s`;
  const perMin = rate * 60;
  if (perMin >= 1) return `${perMin.toFixed(1)}/min`;
  const perHr = rate * 3600;
  return `${perHr.toFixed(0)}/hr`;
}

function getLatestLog(progress: JobProgress | null): string | null {
  if (!progress?.logs?.length) return null;
  const last = progress.logs[progress.logs.length - 1];
  return last.msg;
}

// ============================================================
// Component
// ============================================================

export function ActiveJobs() {
  const [jobs, setJobs] = useState<ActiveJob[]>([]);
  const [, setTick] = useState(0); // force re-render for elapsed time
  const rateTrackers = useRef<Map<string, JobRateTracker>>(new Map());

  const fetchJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs/active");
      if (!res.ok) return;
      const data = await res.json();
      const activeJobs: ActiveJob[] = data.jobs || [];
      setJobs(activeJobs);

      // Update rate trackers
      const now = Date.now();
      const trackers = rateTrackers.current;

      // Clean up trackers for jobs no longer active
      const activeIds = new Set(activeJobs.map((j) => j.id));
      for (const key of trackers.keys()) {
        if (!activeIds.has(key)) trackers.delete(key);
      }

      // Update/create trackers for active jobs
      for (const job of activeJobs) {
        const { done } = getDoneCount(job.type, job.progress);

        let tracker = trackers.get(job.id);
        if (!tracker) {
          tracker = { snapshots: [], rate: 0, etaMs: 0 };
          trackers.set(job.id, tracker);
        }

        // Add snapshot (avoid duplicate timestamps)
        const lastSnap = tracker.snapshots[tracker.snapshots.length - 1];
        if (!lastSnap || lastSnap.done !== done || now - lastSnap.timestamp > 3000) {
          tracker.snapshots.push({ done, timestamp: now });
        }

        // Keep only last 60s of snapshots
        const cutoff = now - 60_000;
        tracker.snapshots = tracker.snapshots.filter((s) => s.timestamp > cutoff);

        // Compute rate + ETA
        const { done: d, total } = getDoneCount(job.type, job.progress);
        const { rate, etaMs } = computeEta(tracker, d, total, job.startedAt);
        tracker.rate = rate;
        tracker.etaMs = etaMs;
      }
    } catch {
      // Silently ignore fetch errors
    }
  }, []);

  useEffect(() => {
    fetchJobs();
    const interval = setInterval(() => {
      fetchJobs();
      setTick((t) => t + 1); // update elapsed time display
    }, 2000);
    return () => clearInterval(interval);
  }, [fetchJobs]);

  if (jobs.length === 0) return null;

  return (
    <Card className="border-blue-200 bg-blue-50/30 shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Zap className="h-4 w-4 text-blue-600" />
          Active Jobs
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {jobs.map((job) => {
          const Icon = JOB_TYPE_ICONS[job.type] || Zap;
          const label = JOB_TYPE_LABELS[job.type] || job.type;
          const { pct, label: progressLabel } = getProgressInfo(job.type, job.progress);
          const latestLog = getLatestLog(job.progress);
          const elapsed = formatElapsed(job.startedAt);
          const errorCount = job.progress?.errors?.length || 0;

          // Rate / ETA
          const tracker = rateTrackers.current.get(job.id);
          const etaStr = tracker ? formatEta(tracker.etaMs) : "";
          const rateStr = tracker ? formatRate(tracker.rate, job.type) : "";

          return (
            <div
              key={job.id}
              className="rounded-lg border border-gray-200 bg-surface p-4"
            >
              {/* Header row */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Icon className="h-4 w-4 text-gray-600" />
                  <span className="text-sm font-semibold text-gray-900">
                    {label}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {errorCount > 0 && (
                    <span className="text-xs text-red-500">
                      {errorCount} error{errorCount !== 1 ? "s" : ""}
                    </span>
                  )}
                  {elapsed && (
                    <span className="flex items-center gap-1 text-xs text-gray-400">
                      <Clock className="h-3 w-3" />
                      {elapsed}
                    </span>
                  )}
                  <Badge
                    variant="secondary"
                    className="gap-1.5 text-xs font-medium"
                  >
                    {job.status === "RUNNING" ? (
                      <Loader2 className="h-3 w-3 animate-spin text-blue-600" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    )}
                    {job.status === "RUNNING" ? "Running" : "Queued"}
                  </Badge>
                </div>
              </div>

              {/* Progress bar */}
              <div className="mt-3">
                <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                  <span>{progressLabel}</span>
                  <div className="flex items-center gap-2">
                    {rateStr && (
                      <span className="text-gray-400">{rateStr}</span>
                    )}
                    <span className="font-medium">{pct}%</span>
                  </div>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-500 to-blue-600 transition-all duration-700 ease-out"
                    style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }}
                  />
                </div>
              </div>

              {/* ETA row */}
              {etaStr && (
                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-blue-600">
                  <Timer className="h-3 w-3" />
                  <span className="font-medium">{etaStr}</span>
                </div>
              )}

              {/* Latest log */}
              {latestLog && (
                <p className="mt-2 truncate text-xs text-gray-500">
                  {latestLog}
                </p>
              )}

              {/* View details link */}
              <div className="mt-2 flex justify-end">
                <Link
                  href={`/admin/pipeline?jobId=${job.id}`}
                  className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                >
                  <ExternalLink className="h-3 w-3" />
                  View Details
                </Link>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
