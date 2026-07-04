"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Search,
  Users,
  BarChart3,
  Sparkles,
  XCircle,
  Copy,
  CheckCircle2,
  Radar,
  Clock,
  AlertTriangle,
  Building2,
  ArrowRightLeft,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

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
  // Discovery fields
  searched?: number;
  deduplicated?: number;
  created?: number;
  scored?: number;
  qualified?: number;
  enriched?: number;
  // Bulk enrich fields
  total?: number;
  // Company expansion fields
  companiesTotal?: number;
  companiesProcessed?: number;
  peopleFound?: number;
  duplicatesSkipped?: number;
  leadsCreated?: number;
  // Full pipeline fields
  apolloEnriched?: number;
  companiesExpanded?: number;
  expandedCreated?: number;
  expandedQualified?: number;
  expandedEnriched?: number;
  crmSynced?: number;
  crmCreated?: number;
  crmUpdated?: number;
  // Close sync fields
  synced?: number;
  // Common
  errors: Array<{ message?: string; phase?: string } | string>;
  logs?: LogEntry[];
}

interface JobData {
  jobId: string;
  type?: string;
  status: string;
  progress: JobProgress | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

interface RecentJob {
  id: string;
  type?: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  phase: string | null;
}

interface PipelineMonitorProps {
  initialJob: JobData | null;
  recentJobs: RecentJob[];
}

// ============================================================
// Helpers
// ============================================================

const PHASE_LABELS: Record<string, string> = {
  SEARCHING: "Discovering (Google Maps)",
  ENRICHING_APOLLO: "Preparing Contacts",
  ENRICHING_CONTACTS: "Enriching Contacts",
  DEDUPLICATING: "Deduplicating",
  CREATING_LEADS: "Creating Leads",
  CREATING: "Creating Leads",
  SCORING: "Scoring Leads",
  ENRICHING_QUALIFIED: "Enriching Qualified",
  ENRICHING: "Enriching Leads",
  EXPANDING: "Expanding Companies",
  SCORING_EXPANDED: "Scoring Expanded",
  ENRICHING_EXPANDED: "Enriching Expanded",
  SYNCING_CRM: "Syncing to Close CRM",
  SYNCING: "Syncing to Close CRM",
  COMPLETE: "Complete",
  FAILED: "Failed",
};

const JOB_TYPE_LABELS: Record<string, string> = {
  FULL_PIPELINE: "Full Pipeline",
  LEAD_DISCOVERY: "Discovery",
  BULK_ENRICH: "Bulk Enrich",
  COMPANY_EXPANSION: "Expansion",
  CLOSE_SYNC: "Close Sync",
  TRIGGER_SCAN: "Trigger Scan",
  SCHEDULED_DISCOVERY: "Scheduled Discovery",
  CLOSE_REVERSE_SYNC: "Reverse Sync",
};

function formatTime(dateStr: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function getLogPrefix(type: LogEntry["type"]): string {
  switch (type) {
    case "success":
      return "OK";
    case "error":
      return "!!";
    case "warn":
      return ">>";
    default:
      return "  ";
  }
}

function getLogColor(type: LogEntry["type"]): string {
  switch (type) {
    case "success":
      return "text-green-400";
    case "error":
      return "text-red-400";
    case "warn":
      return "text-yellow-400";
    default:
      return "text-gray-400";
  }
}

function getStatusBadge(status: string) {
  switch (status) {
    case "RUNNING":
      return (
        <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30 animate-pulse">
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-blue-400 animate-pulse" />
          LIVE
        </Badge>
      );
    case "COMPLETED":
      return (
        <Badge className="bg-green-500/20 text-green-400 border-green-500/30">
          <CheckCircle2 className="mr-1 h-3 w-3" />
          COMPLETED
        </Badge>
      );
    case "FAILED":
      return (
        <Badge className="bg-red-500/20 text-red-400 border-red-500/30">
          <XCircle className="mr-1 h-3 w-3" />
          FAILED
        </Badge>
      );
    default:
      return (
        <Badge className="bg-gray-500/20 text-gray-400 border-gray-500/30">
          <Clock className="mr-1 h-3 w-3" />
          {status}
        </Badge>
      );
  }
}

function isFullPipelineJob(job: JobData | null): boolean {
  return job?.type === "FULL_PIPELINE";
}

function isCloseSyncJob(job: JobData | null): boolean {
  return job?.type === "CLOSE_SYNC";
}

// ============================================================
// Component
// ============================================================

export function PipelineMonitor({
  initialJob,
  recentJobs,
}: PipelineMonitorProps) {
  const [job, setJob] = useState<JobData | null>(initialJob);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(
    initialJob?.jobId || null
  );
  const [isAutoScroll, setIsAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const terminalRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  // ---- Polling ----
  const fetchJob = useCallback(async (jobId: string) => {
    try {
      // Use the unified pipeline endpoint which handles all job types
      const res = await fetch(`/api/pipeline/run?jobId=${jobId}`);
      if (!res.ok) {
        // Fallback to discovery endpoint for legacy jobs
        const res2 = await fetch(`/api/leads/discover?jobId=${jobId}`);
        if (!res2.ok) return;
        const data = await res2.json();
        setJob(data);
        return;
      }
      const data = await res.json();
      setJob(data);
    } catch {
      // Silently retry on next poll
    }
  }, []);

  useEffect(() => {
    if (!selectedJobId) return;

    // Only poll if the job is currently running
    if (job?.status !== "RUNNING") return;

    const interval = setInterval(() => {
      fetchJob(selectedJobId);
    }, 1500);

    return () => clearInterval(interval);
  }, [selectedJobId, job?.status, fetchJob]);

  // ---- Auto-scroll ----
  useEffect(() => {
    if (isAutoScroll && scrollAreaRef.current) {
      scrollAreaRef.current.scrollTop = scrollAreaRef.current.scrollHeight;
    }
  }, [job?.progress?.logs?.length, isAutoScroll]);

  const handleScroll = () => {
    if (!scrollAreaRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollAreaRef.current;
    const isNearBottom = scrollHeight - scrollTop - clientHeight < 40;
    setIsAutoScroll(isNearBottom);
  };

  // ---- Job selection ----
  const handleJobSelect = (jobId: string) => {
    setSelectedJobId(jobId);
    setIsAutoScroll(true);
    fetchJob(jobId);
  };

  // ---- Copy logs ----
  const handleCopyLogs = () => {
    const logs = job?.progress?.logs;
    if (!logs?.length) return;
    const text = logs
      .map((l) => `[${l.ts}] ${getLogPrefix(l.type)} ${l.msg}`)
      .join("\n");
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const progress = job?.progress;
  const logs = progress?.logs || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Pipeline Monitor
          </h1>
          <p className="text-sm text-gray-500">
            Real-time pipeline activity
          </p>
        </div>
        <div className="flex items-center gap-3">
          {job && getStatusBadge(job.status)}
          <Select
            value={selectedJobId || ""}
            onValueChange={handleJobSelect}
          >
            <SelectTrigger className="w-[300px]">
              <SelectValue placeholder="Select a job..." />
            </SelectTrigger>
            <SelectContent>
              {recentJobs.map((rj) => (
                <SelectItem key={rj.id} value={rj.id}>
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "inline-block h-2 w-2 rounded-full",
                        rj.status === "RUNNING"
                          ? "bg-blue-500"
                          : rj.status === "COMPLETED"
                          ? "bg-green-500"
                          : rj.status === "FAILED"
                          ? "bg-red-500"
                          : "bg-gray-400"
                      )}
                    />
                    <span className="text-xs font-medium text-gray-500">
                      {JOB_TYPE_LABELS[rj.type || ""] || rj.type}
                    </span>
                    {formatDate(rj.createdAt)}
                    {rj.phase && (
                      <span className="text-xs text-gray-400">
                        — {PHASE_LABELS[rj.phase] || rj.phase}
                      </span>
                    )}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Phase Stepper */}
      {progress && (
        <PhaseStepper
          currentPhase={progress.phase}
          jobType={job?.type || "LEAD_DISCOVERY"}
          jobStatus={job?.status || ""}
          progress={progress}
          startedAt={job?.startedAt || null}
          completedAt={job?.completedAt || null}
          error={job?.error || null}
        />
      )}

      {/* Stats Grid — adapts to job type */}
      {progress && (
        <div className="grid grid-cols-4 lg:grid-cols-8 gap-3">
          {isFullPipelineJob(job) ? (
            /* Full pipeline stats */
            <>
              <StatCard label="Searched" value={progress.searched || 0} icon={Search} color="text-blue-600" />
              <StatCard label="Created" value={(progress.created || 0) + (progress.expandedCreated || 0)} icon={Users} color="text-indigo-600" />
              <StatCard label="Qualified" value={(progress.qualified || 0) + (progress.expandedQualified || 0)} icon={CheckCircle2} color="text-green-600" />
              <StatCard label="Enriched" value={(progress.enriched || 0) + (progress.expandedEnriched || 0)} icon={Sparkles} color="text-amber-600" />
              <StatCard label="Companies" value={progress.companiesExpanded || 0} icon={Building2} color="text-purple-600" />
              <StatCard label="Expanded" value={progress.expandedCreated || 0} icon={Users} color="text-violet-600" />
              <StatCard label="CRM Synced" value={progress.crmSynced || 0} icon={ArrowRightLeft} color="text-emerald-600" />
              <StatCard label="Errors" value={progress.errors?.length || 0} icon={AlertTriangle} color="text-red-500" />
            </>
          ) : isCloseSyncJob(job) ? (
            /* Close sync stats */
            <>
              <StatCard label="Total" value={progress.total || 0} icon={Users} color="text-blue-600" />
              <StatCard label="Synced" value={progress.synced || 0} icon={ArrowRightLeft} color="text-green-600" />
              <StatCard label="Created" value={progress.crmCreated || 0} icon={CheckCircle2} color="text-emerald-600" />
              <StatCard label="Updated" value={progress.crmUpdated || 0} icon={Sparkles} color="text-amber-600" />
            </>
          ) : progress.searched != null ? (
            /* Discovery stats */
            <>
              <StatCard label="Searched" value={progress.searched} icon={Search} color="text-blue-600" />
              <StatCard label="Duplicates" value={progress.deduplicated || 0} icon={XCircle} color="text-orange-500" />
              <StatCard label="New Leads" value={progress.created || 0} icon={Users} color="text-indigo-600" />
              <StatCard label="Scored" value={progress.scored || 0} icon={BarChart3} color="text-purple-600" />
              <StatCard label="Qualified" value={progress.qualified || 0} icon={CheckCircle2} color="text-green-600" />
              <StatCard label="Enriched" value={progress.enriched || 0} icon={Sparkles} color="text-amber-600" />
            </>
          ) : progress.companiesTotal != null ? (
            /* Company expansion stats */
            <>
              <StatCard label="Companies" value={progress.companiesTotal} icon={Search} color="text-blue-600" />
              <StatCard label="Searched" value={progress.companiesProcessed || 0} icon={CheckCircle2} color="text-green-600" />
              <StatCard label="People Found" value={progress.peopleFound || 0} icon={Users} color="text-indigo-600" />
              <StatCard label="Created" value={progress.leadsCreated || 0} icon={Sparkles} color="text-amber-600" />
            </>
          ) : progress.total != null ? (
            /* Bulk enrichment stats */
            <>
              <StatCard label="Total" value={progress.total} icon={Users} color="text-blue-600" />
              <StatCard label="Enriched" value={progress.enriched || 0} icon={Sparkles} color="text-green-600" />
              <StatCard label="Remaining" value={(progress.total || 0) - (progress.enriched || 0)} icon={BarChart3} color="text-purple-600" />
              <StatCard label="Errors" value={progress.errors?.length || 0} icon={AlertTriangle} color="text-red-500" />
            </>
          ) : (
            <>
              <StatCard label="Enriched" value={progress.enriched || 0} icon={Sparkles} color="text-green-600" />
              <StatCard label="Errors" value={progress.errors?.length || 0} icon={AlertTriangle} color="text-red-500" />
            </>
          )}
        </div>
      )}

      {/* Terminal View */}
      <div className="relative rounded-xl border border-gray-800 bg-gray-950 shadow-2xl overflow-hidden">
        {/* Terminal Title Bar */}
        <div className="flex items-center justify-between border-b border-gray-800 bg-gray-900 px-4 py-2">
          <div className="flex items-center gap-2">
            <div className="flex gap-1.5">
              <div className="h-3 w-3 rounded-full bg-red-500/80" />
              <div className="h-3 w-3 rounded-full bg-yellow-500/80" />
              <div className="h-3 w-3 rounded-full bg-green-500/80" />
            </div>
            <span className="ml-2 text-xs text-gray-500 font-mono">
              pipeline — {job?.type ? (JOB_TYPE_LABELS[job.type] || job.type).toLowerCase() : "idle"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!isAutoScroll && job?.status === "RUNNING" && (
              <button
                onClick={() => {
                  setIsAutoScroll(true);
                  if (scrollAreaRef.current) {
                    scrollAreaRef.current.scrollTop =
                      scrollAreaRef.current.scrollHeight;
                  }
                }}
                className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
              >
                ↓ Resume auto-scroll
              </button>
            )}
            <button
              onClick={handleCopyLogs}
              className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-300 transition-colors"
            >
              {copied ? (
                <>
                  <CheckCircle2 className="h-3 w-3 text-green-400" />
                  <span className="text-green-400">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Terminal Content */}
        <div
          ref={scrollAreaRef}
          onScroll={handleScroll}
          className="h-[500px] overflow-y-auto p-4 font-mono text-sm leading-relaxed"
        >
          <div ref={terminalRef}>
            {logs.length === 0 && (
              <div className="flex flex-col items-center justify-center h-[400px] text-gray-600">
                <Radar className="h-12 w-12 mb-4 opacity-30" />
                <p className="text-sm">No pipeline activity yet.</p>
                <p className="text-xs mt-1 text-gray-700">
                  Click &quot;Run Full Pipeline&quot; above to start hunting leads.
                </p>
              </div>
            )}
            {logs.map((log, i) => (
              <div
                key={i}
                className={cn(
                  "flex gap-2 py-0.5 hover:bg-gray-900/50 px-1 -mx-1 rounded",
                  getLogColor(log.type)
                )}
              >
                <span className="text-gray-600 select-none shrink-0">
                  [{log.ts}]
                </span>
                <span
                  className={cn(
                    "w-5 text-right shrink-0 font-bold",
                    log.type === "success" && "text-green-500",
                    log.type === "error" && "text-red-500",
                    log.type === "warn" && "text-yellow-500"
                  )}
                >
                  {getLogPrefix(log.type)}
                </span>
                <span className="break-all">{log.msg}</span>
              </div>
            ))}
            {/* Blinking cursor when running */}
            {job?.status === "RUNNING" && (
              <div className="flex items-center gap-2 py-0.5 px-1">
                <span className="text-green-400 animate-pulse">▌</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Error Summary */}
      {progress && progress.errors.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <h3 className="flex items-center gap-2 text-sm font-medium text-red-800 mb-2">
            <AlertTriangle className="h-4 w-4" />
            Errors ({progress.errors.length})
          </h3>
          <ul className="space-y-1">
            {progress.errors.map((err, i) => (
              <li key={i} className="text-xs text-red-700 font-mono">
                {typeof err === "string" ? err : `[${err.phase || "?"}] ${err.message || "Unknown error"}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ============================================================
// Phase Stepper
// ============================================================

interface PhaseStep {
  key: string;
  label: string;
  icon: React.ElementType;
  countKey?: keyof JobProgress;
}

const FULL_PIPELINE_STEPS: PhaseStep[] = [
  { key: "SEARCHING", label: "Discovery", icon: Search, countKey: "searched" },
  { key: "ENRICHING_APOLLO", label: "Contacts", icon: Users, countKey: "apolloEnriched" },
  { key: "SCORING", label: "Scoring", icon: BarChart3, countKey: "scored" },
  { key: "ENRICHING", label: "Enrichment", icon: Sparkles, countKey: "enriched" },
  { key: "EXPANDING", label: "Expansion", icon: Building2, countKey: "companiesExpanded" },
  { key: "SYNCING_CRM", label: "CRM Sync", icon: ArrowRightLeft, countKey: "crmSynced" },
  { key: "COMPLETE", label: "Complete", icon: CheckCircle2 },
];

const DISCOVERY_STEPS: PhaseStep[] = [
  { key: "SEARCHING", label: "Discovery", icon: Search, countKey: "searched" },
  { key: "SCORING", label: "Scoring", icon: BarChart3, countKey: "scored" },
  { key: "ENRICHING", label: "Enrichment", icon: Sparkles, countKey: "enriched" },
  { key: "COMPLETE", label: "Complete", icon: CheckCircle2 },
];

const BULK_ENRICH_STEPS: PhaseStep[] = [
  { key: "ENRICHING", label: "Enrichment", icon: Sparkles, countKey: "enriched" },
  { key: "COMPLETE", label: "Complete", icon: CheckCircle2 },
];

// Map phases to their ordinal position for comparison
function getPhaseIndex(phase: string, steps: PhaseStep[]): number {
  // Handle sub-phases by mapping them to their parent step
  const phaseAliases: Record<string, string> = {
    DEDUPLICATING: "SEARCHING",
    CREATING_LEADS: "SEARCHING",
    CREATING: "SEARCHING",
    ENRICHING_CONTACTS: "ENRICHING_APOLLO",
    ENRICHING_QUALIFIED: "ENRICHING",
    SCORING_EXPANDED: "EXPANDING",
    ENRICHING_EXPANDED: "EXPANDING",
    SYNCING: "SYNCING_CRM",
    FAILED: "COMPLETE",
  };
  const normalized = phaseAliases[phase] || phase;
  return steps.findIndex((s) => s.key === normalized);
}

function PhaseStepper({
  currentPhase,
  jobType,
  jobStatus,
  progress,
  startedAt,
  completedAt,
  error,
}: {
  currentPhase: string;
  jobType: string;
  jobStatus: string;
  progress: JobProgress;
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
}) {
  const steps =
    jobType === "FULL_PIPELINE"
      ? FULL_PIPELINE_STEPS
      : jobType === "BULK_ENRICH"
      ? BULK_ENRICH_STEPS
      : DISCOVERY_STEPS;

  const currentIndex = getPhaseIndex(currentPhase, steps);
  const isComplete = jobStatus === "COMPLETED";
  const isFailed = jobStatus === "FAILED";

  return (
    <div className="rounded-lg border border-gray-200 bg-surface p-4">
      {/* Info row */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs">
            {JOB_TYPE_LABELS[jobType] || jobType}
          </Badge>
          {startedAt && (
            <span className="text-xs text-gray-500">
              Started {formatTime(startedAt)}
            </span>
          )}
          {completedAt && (
            <>
              <span className="text-gray-300">|</span>
              <span className="text-xs text-gray-500">
                Finished {formatTime(completedAt)}
              </span>
            </>
          )}
        </div>
        {error && (
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-red-500" />
            <span className="text-xs text-red-600 truncate max-w-[300px]">
              {error}
            </span>
          </div>
        )}
      </div>

      {/* Steps */}
      <div className="flex items-start">
        {steps.map((step, i) => {
          const Icon = step.icon;
          const isPast = isComplete || i < currentIndex;
          const isCurrent = !isComplete && !isFailed && i === currentIndex;
          const isFutureStep = !isComplete && i > currentIndex;
          const count = step.countKey ? (progress[step.countKey] as number) || 0 : null;

          return (
            <div key={step.key} className="flex items-start flex-1">
              {/* Step circle + label */}
              <div className="flex flex-col items-center">
                <div
                  className={cn(
                    "flex items-center justify-center h-8 w-8 rounded-full border-2 transition-all",
                    isPast && "border-green-500 bg-green-50 text-green-600",
                    isCurrent && "border-blue-500 bg-blue-50 text-blue-600 animate-pulse",
                    isFailed && i === currentIndex && "border-red-500 bg-red-50 text-red-600",
                    isFutureStep && "border-gray-200 bg-gray-50 text-gray-400"
                  )}
                >
                  {isPast ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <Icon className="h-4 w-4" />
                  )}
                </div>
                <span
                  className={cn(
                    "mt-1.5 text-[11px] font-medium text-center",
                    isPast && "text-green-700",
                    isCurrent && "text-blue-700",
                    isFailed && i === currentIndex && "text-red-700",
                    isFutureStep && "text-gray-400"
                  )}
                >
                  {step.label}
                </span>
                {count !== null && count > 0 && (
                  <span className="text-[10px] text-gray-500 tabular-nums">
                    {count}
                  </span>
                )}
              </div>

              {/* Connector line */}
              {i < steps.length - 1 && (
                <div className="flex-1 mt-4 mx-1.5">
                  <div
                    className={cn(
                      "h-0.5 w-full rounded-full",
                      isPast ? "bg-green-400" : "bg-gray-200"
                    )}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Stat Card
// ============================================================

function StatCard({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: number;
  icon: React.ElementType;
  color: string;
}) {
  return (
    <Card>
      <CardContent className="p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-gray-500">{label}</span>
          <Icon className={cn("h-3.5 w-3.5", color)} />
        </div>
        <p className="mt-1 text-xl font-bold text-gray-900">{value}</p>
      </CardContent>
    </Card>
  );
}
