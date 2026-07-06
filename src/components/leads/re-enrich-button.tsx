"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ReEnrichButtonProps {
  leadId: string;
  /** Button label — defaults to "Re-Enrich" */
  label?: string;
  /** Use the Sparkles icon instead of the refresh arrows */
  sparkles?: boolean;
  className?: string;
}

/**
 * Runs enrichment for a lead via the free-source route (DuckDuckGo search +
 * Jina website scraping). Takes 20-60s; the button shows progress inline.
 */
export function ReEnrichButton({
  leadId,
  label = "Re-Enrich",
  sparkles = false,
  className,
}: ReEnrichButtonProps) {
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const run = async () => {
    setLoading(true);
    const toastId = toast.loading("Enriching — searching the web and reading the site…");
    try {
      const res = await fetch(`/api/leads/${leadId}/enrich`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || "Enrichment failed", { id: toastId });
        return;
      }
      toast.success("Lead enriched", { id: toastId });
      router.refresh();
    } catch {
      toast.error("Network error during enrichment", { id: toastId });
    } finally {
      setLoading(false);
    }
  };

  const Icon = sparkles ? Sparkles : RefreshCw;

  return (
    <Button variant="outline" size="sm" onClick={run} disabled={loading} className={className}>
      {loading ? (
        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
      ) : (
        <Icon className="mr-2 h-3.5 w-3.5" />
      )}
      {loading ? "Enriching…" : label}
    </Button>
  );
}
