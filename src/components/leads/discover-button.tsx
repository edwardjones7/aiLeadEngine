"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Radar, Loader2, CheckCircle2, AlertCircle, Search, Users, Brain, Sparkles, Filter, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

interface DiscoveryProgress {
  phase: string;
  searched: number;
  deduplicated: number;
  created: number;
  scored: number;
  qualified: number;
  disqualified: number;
  enriched: number;
  errors: Array<{ leadId: string; phase: string; message: string }>;
}

interface JobStatus {
  jobId: string;
  status: string;
  progress: DiscoveryProgress | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

const PHASE_LABELS: Record<string, { label: string; icon: React.ReactNode }> = {
  SEARCHING: {
    label: "Discovering businesses (Google Maps)...",
    icon: <Search className="h-4 w-4 animate-pulse" />,
  },
  DEDUPLICATING: {
    label: "Removing duplicate leads...",
    icon: <Filter className="h-4 w-4 animate-pulse" />,
  },
  CREATING: {
    label: "Creating new lead records...",
    icon: <Users className="h-4 w-4 animate-pulse" />,
  },
  SCORING: {
    label: "Scoring leads with AI...",
    icon: <Brain className="h-4 w-4 animate-pulse" />,
  },
  ENRICHING: {
    label: "Enriching qualified leads...",
    icon: <Sparkles className="h-4 w-4 animate-pulse" />,
  },
  COMPLETED: {
    label: "Discovery complete!",
    icon: <CheckCircle2 className="h-4 w-4 text-green-500" />,
  },
  FAILED: {
    label: "Pipeline encountered an error",
    icon: <AlertCircle className="h-4 w-4 text-red-500" />,
  },
};

export function DiscoverButton() {
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  const isRunning =
    jobStatus?.status === "QUEUED" || jobStatus?.status === "RUNNING";
  const isCompleted = jobStatus?.status === "COMPLETED";
  const isFailed = jobStatus?.status === "FAILED";

  const pollProgress = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/leads/discover?jobId=${id}`);
      if (!res.ok) throw new Error("Failed to fetch job status");
      const data: JobStatus = await res.json();
      setJobStatus(data);

      // Stop polling if done
      if (data.status === "COMPLETED" || data.status === "FAILED") {
        if (pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
      }
    } catch (err) {
      console.error("Poll error:", err);
    }
  }, []);

  const startDiscovery = async () => {
    setStarting(true);
    setError(null);
    setJobStatus(null);

    try {
      const res = await fetch("/api/leads/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      const data = await res.json();

      if (!res.ok) {
        // If a job is already running, poll that instead
        if (res.status === 409 && data.jobId) {
          setJobId(data.jobId);
          setOpen(true);
          pollProgress(data.jobId);
          pollRef.current = setInterval(() => pollProgress(data.jobId), 2000);
          return;
        }
        throw new Error(data.error || "Failed to start discovery");
      }

      setJobId(data.jobId);
      setOpen(true);

      // Start polling
      pollProgress(data.jobId);
      pollRef.current = setInterval(() => pollProgress(data.jobId), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setStarting(false);
    }
  };

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
      }
    };
  }, []);

  const handleClose = () => {
    setOpen(false);
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    // Refresh page if discovery completed to show new leads
    if (isCompleted) {
      window.location.reload();
    }
  };

  const progress = jobStatus?.progress;
  const currentPhase = isFailed
    ? "FAILED"
    : isCompleted
      ? "COMPLETED"
      : progress?.phase || "SEARCHING";
  const phaseInfo = PHASE_LABELS[currentPhase] || PHASE_LABELS.SEARCHING;

  return (
    <>
      <Button
        onClick={startDiscovery}
        disabled={starting}
        variant="outline"
        className="border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 hover:text-blue-800"
      >
        {starting ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Radar className="mr-2 h-4 w-4" />
        )}
        Discover Leads
      </Button>

      {error && !open && (
        <span className="ml-2 text-xs text-red-600">{error}</span>
      )}

      <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Radar className="h-5 w-5 text-blue-600" />
              Lead Discovery Pipeline
            </DialogTitle>
            <DialogDescription>
              Finding and qualifying ICP-matching prospects
            </DialogDescription>
          </DialogHeader>

          {/* Phase indicator */}
          <div
            className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium ${
              isFailed
                ? "bg-red-50 text-red-700"
                : isCompleted
                  ? "bg-green-50 text-green-700"
                  : "bg-blue-50 text-blue-700"
            }`}
          >
            {phaseInfo.icon}
            {phaseInfo.label}
          </div>

          {/* Stats grid */}
          {progress && (
            <div className="grid grid-cols-3 gap-3">
              <StatCard
                label="Searched"
                value={progress.searched}
                icon={<Search className="h-3.5 w-3.5" />}
                color="text-slate-600"
              />
              <StatCard
                label="Duplicates"
                value={progress.deduplicated}
                icon={<XCircle className="h-3.5 w-3.5" />}
                color="text-amber-600"
              />
              <StatCard
                label="New Leads"
                value={progress.created}
                icon={<Users className="h-3.5 w-3.5" />}
                color="text-blue-600"
              />
              <StatCard
                label="Scored"
                value={progress.scored}
                icon={<Brain className="h-3.5 w-3.5" />}
                color="text-purple-600"
              />
              <StatCard
                label="Qualified"
                value={progress.qualified}
                icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                color="text-green-600"
              />
              <StatCard
                label="Enriched"
                value={progress.enriched}
                icon={<Sparkles className="h-3.5 w-3.5" />}
                color="text-indigo-600"
              />
            </div>
          )}

          {/* Progress bar */}
          {isRunning && progress && progress.created > 0 && (
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                <div
                  className="h-full rounded-full bg-blue-500 transition-all duration-500"
                  style={{
                    width: `${Math.round(
                      ((progress.scored + progress.enriched) /
                        (progress.created * 2)) *
                        100
                    )}%`,
                  }}
                />
              </div>
              <p className="text-center text-xs text-gray-400">
                {progress.scored} of {progress.created} scored
                {progress.qualified > 0 &&
                  ` | ${progress.enriched} of ${progress.qualified} enriched`}
              </p>
            </div>
          )}

          {/* Errors */}
          {progress && progress.errors.length > 0 && (
            <div className="max-h-24 overflow-y-auto rounded-lg bg-red-50 p-2.5">
              <p className="mb-1 text-xs font-medium text-red-700">
                {progress.errors.length} error{progress.errors.length !== 1 ? "s" : ""}:
              </p>
              {progress.errors.slice(-3).map((err, i) => (
                <p key={i} className="text-xs text-red-600 truncate">
                  [{err.phase}] {err.message}
                </p>
              ))}
            </div>
          )}

          {/* Job error */}
          {isFailed && jobStatus?.error && (
            <div className="rounded-lg bg-red-50 p-3">
              <p className="text-sm text-red-700">{jobStatus.error}</p>
            </div>
          )}

          {/* Completion summary */}
          {isCompleted && progress && (
            <div className="rounded-lg bg-green-50 p-3">
              <p className="text-sm font-medium text-green-800">
                Discovery completed successfully!
              </p>
              <p className="mt-1 text-xs text-green-600">
                Found {progress.created} new leads, {progress.qualified} qualified,{" "}
                {progress.enriched} enriched and ready for outreach.
              </p>
            </div>
          )}

          <DialogFooter>
            {(isCompleted || isFailed) && (
              <Button onClick={handleClose} className="w-full">
                {isCompleted ? "View Leads" : "Close"}
              </Button>
            )}
            {isRunning && (
              <p className="w-full text-center text-xs text-gray-400">
                Pipeline running in background. You can close this dialog.
              </p>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatCard({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  color: string;
}) {
  return (
    <div className="rounded-lg border border-gray-100 bg-gray-50/50 p-2.5 text-center">
      <div className={`mx-auto mb-1 flex items-center justify-center gap-1 ${color}`}>
        {icon}
        <span className="text-lg font-bold tabular-nums">{value}</span>
      </div>
      <p className="text-[10px] font-medium uppercase tracking-wider text-gray-400">
        {label}
      </p>
    </div>
  );
}
