"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, Building2, X, Loader2, ExternalLink, ArrowRightLeft, ShieldCheck, Download, BookmarkCheck, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SerializedLead } from "./leads-table-client";

interface BulkActionBarProps {
  selectedIds: Set<string>;
  leads: SerializedLead[];
  onClear: () => void;
  onComplete: () => void;
}

export function BulkActionBar({
  selectedIds,
  leads,
  onClear,
  onComplete,
}: BulkActionBarProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [result, setResult] = useState<{
    type: "success" | "error";
    message: string;
    jobId?: string;
  } | null>(null);
  const router = useRouter();

  const count = selectedIds.size;

  // Count unique companies with domains for expand
  const selectedLeads = leads.filter((l) => selectedIds.has(l.id));
  const uniqueDomains = new Set(
    selectedLeads.map((l) => l.companyDomain).filter(Boolean)
  );

  const handleBulkEnrich = async () => {
    setLoading("enrich");
    setResult(null);
    try {
      const res = await fetch("/api/leads/bulk-enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult({ type: "error", message: data.error || "Failed to start enrichment" });
        return;
      }
      setResult({
        type: "success",
        message: `Enrichment started for ${count} leads`,
        jobId: data.jobId,
      });
    } catch {
      setResult({ type: "error", message: "Network error" });
    } finally {
      setLoading(null);
    }
  };

  const handleExpandCompanies = async () => {
    setLoading("expand");
    setResult(null);
    try {
      const res = await fetch("/api/leads/bulk-expand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult({ type: "error", message: data.error || "Failed to start expansion" });
        return;
      }
      setResult({
        type: "success",
        message: `Expanding ${data.companyCount} companies`,
        jobId: data.jobId,
      });
    } catch {
      setResult({ type: "error", message: "Network error" });
    } finally {
      setLoading(null);
    }
  };

  const handleCloseSync = async () => {
    setLoading("close");
    setResult(null);
    try {
      const res = await fetch("/api/leads/batch-close-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult({ type: "error", message: data.error || "Failed to start Close sync" });
        return;
      }
      setResult({
        type: "success",
        message: `Syncing ${data.leadCount} leads to Close CRM`,
        jobId: data.jobId,
      });
    } catch {
      setResult({ type: "error", message: "Network error" });
    } finally {
      setLoading(null);
    }
  };

  const handleValidateEmails = async () => {
    setLoading("validate");
    setResult(null);
    try {
      const ids = Array.from(selectedIds);
      // Validate in batches of 100
      const batchSize = 100;
      let totalValid = 0;
      let totalInvalid = 0;
      let totalNoEmail = 0;

      for (let i = 0; i < ids.length; i += batchSize) {
        const batch = ids.slice(i, i + batchSize);
        const res = await fetch("/api/leads/validate-emails", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: batch }),
        });
        const data = await res.json();
        if (!res.ok) {
          setResult({ type: "error", message: data.error || "Validation failed" });
          return;
        }
        totalValid += data.valid;
        totalInvalid += data.invalid;
        totalNoEmail += data.noEmail;
      }

      setResult({
        type: "success",
        message: `${totalValid} valid, ${totalInvalid} invalid, ${totalNoEmail} no email`,
      });
    } catch {
      setResult({ type: "error", message: "Network error" });
    } finally {
      setLoading(null);
    }
  };

  const handleExclusion = async (exclusion: "DO_NOT_SEARCH" | "WRONG_ICP") => {
    setLoading(exclusion);
    setResult(null);
    try {
      const res = await fetch("/api/leads/bulk-exclusion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(selectedIds), exclusion }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult({ type: "error", message: data.error || "Failed to update leads" });
        return;
      }
      setResult({
        type: "success",
        message:
          exclusion === "WRONG_ICP"
            ? `${data.updated} moved to Wrong ICP — won't be pulled again`
            : `${data.updated} kept — won't be pulled again`,
      });
      onClear();
      router.refresh();
    } catch {
      setResult({ type: "error", message: "Network error" });
    } finally {
      setLoading(null);
    }
  };

  const handleExport = () => {
    const ids = Array.from(selectedIds).join(",");
    const url = `/api/leads/export?ids=${encodeURIComponent(ids)}`;
    // Trigger download
    const a = document.createElement("a");
    a.href = url;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2">
      <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-surface px-5 py-3 shadow-2xl">
        {/* Count */}
        <span className="text-sm font-medium text-gray-700">
          {count} lead{count !== 1 ? "s" : ""} selected
        </span>

        <div className="h-5 w-px bg-gray-200" />

        {/* Actions */}
        <Button
          size="sm"
          onClick={handleBulkEnrich}
          disabled={loading !== null}
          className="bg-indigo-600 hover:bg-indigo-700"
        >
          {loading === "enrich" ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
          )}
          Enrich
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={handleValidateEmails}
          disabled={loading !== null}
        >
          {loading === "validate" ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
          )}
          Validate
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={handleExpandCompanies}
          disabled={loading !== null || uniqueDomains.size === 0}
          title={
            uniqueDomains.size === 0
              ? "No company domains found in selected leads"
              : `Find more contacts at ${uniqueDomains.size} companies`
          }
        >
          {loading === "expand" ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Building2 className="mr-1.5 h-3.5 w-3.5" />
          )}
          Expand
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={handleCloseSync}
          disabled={loading !== null}
          className="border-emerald-200 text-emerald-700 hover:bg-emerald-50"
        >
          {loading === "close" ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <ArrowRightLeft className="mr-1.5 h-3.5 w-3.5" />
          )}
          CRM Sync
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={() => handleExclusion("DO_NOT_SEARCH")}
          disabled={loading !== null}
          title="Keep these — in our ICP, never pull them in a search again"
        >
          {loading === "DO_NOT_SEARCH" ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <BookmarkCheck className="mr-1.5 h-3.5 w-3.5" />
          )}
          Keep
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={() => handleExclusion("WRONG_ICP")}
          disabled={loading !== null}
          className="border-red-200 text-red-600 hover:bg-red-50"
          title="Junk — move off the list and never pull again"
        >
          {loading === "WRONG_ICP" ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Ban className="mr-1.5 h-3.5 w-3.5" />
          )}
          Wrong ICP
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={handleExport}
          disabled={loading !== null}
        >
          <Download className="mr-1.5 h-3.5 w-3.5" />
          Export
        </Button>

        {/* Result message */}
        {result && (
          <>
            <div className="h-5 w-px bg-gray-200" />
            <span
              className={`text-xs ${result.type === "success" ? "text-green-600" : "text-red-600"}`}
            >
              {result.message}
            </span>
            {result.jobId && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs text-blue-600"
                onClick={() => router.push(`/admin/pipeline?jobId=${result.jobId}`)}
              >
                <ExternalLink className="mr-1 h-3 w-3" />
                Monitor
              </Button>
            )}
          </>
        )}

        {/* Clear */}
        <Button
          size="sm"
          variant="ghost"
          onClick={onClear}
          className="ml-1 h-7 w-7 p-0 text-gray-400 hover:text-gray-600"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
