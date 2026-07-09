"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Flame,
  Sun,
  Snowflake,
  Building2,
  Mail,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { LEAD_STATUSES } from "@/lib/constants";
import { BulkActionBar } from "./bulk-action-bar";
import { PushToOutreachButton } from "./push-to-outreach-button";
import { SearchExclusionButtons } from "./search-exclusion-buttons";
import { TierBadge } from "./tier-badge";
import type { SerializedLead, FilterParams } from "./leads-table-client";

interface LeadsGridClientProps {
  leads: SerializedLead[];
  totalCount: number;
  filterParams: FilterParams;
}

export function LeadsGridClient({ leads, totalCount, filterParams }: LeadsGridClientProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [allMatchingSelected, setAllMatchingSelected] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  const router = useRouter();

  const allOnPageSelected =
    leads.length > 0 && leads.every((l) => selectedIds.has(l.id));
  const someSelected = selectedIds.size > 0;
  const hasMorePages = totalCount > leads.length;

  const toggleAll = () => {
    if (allOnPageSelected) {
      setSelectedIds(new Set());
      setAllMatchingSelected(false);
    } else {
      setSelectedIds(new Set(leads.map((l) => l.id)));
    }
  };

  const selectAllMatching = async () => {
    setLoadingAll(true);
    try {
      const p = new URLSearchParams();
      if (filterParams.status) p.set("status", filterParams.status);
      if (filterParams.search) p.set("search", filterParams.search);
      if (filterParams.source) p.set("source", filterParams.source);
      if (filterParams.timing) p.set("timing", filterParams.timing);
      if (filterParams.batch) p.set("batch", filterParams.batch);
      const res = await fetch(`/api/leads/ids?${p.toString()}`);
      const data = await res.json();
      if (data.ids) {
        setSelectedIds(new Set(data.ids));
        setAllMatchingSelected(true);
      }
    } catch {
      // Fall back to page selection
    } finally {
      setLoadingAll(false);
    }
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
    setAllMatchingSelected(false);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setAllMatchingSelected(false);
  };

  const getTimingIcon = (timing: string | null) => {
    switch (timing) {
      case "hot":
        return <Flame className="h-3.5 w-3.5 text-red-500" />;
      case "warm":
        return <Sun className="h-3.5 w-3.5 text-amber-500" />;
      case "nurture":
        return <Snowflake className="h-3.5 w-3.5 text-blue-400" />;
      default:
        return null;
    }
  };

  const getStatusBadge = (status: string) => {
    const statusDef = LEAD_STATUSES.find((s) => s.value === status);
    return (
      <Badge variant="secondary" className="text-xs font-medium">
        <span
          className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${statusDef?.color || "bg-gray-400"}`}
        />
        {statusDef?.label || status}
      </Badge>
    );
  };

  return (
    <>
      {/* Select All Bar */}
      <div className="flex items-center gap-3 px-1 pb-2">
        <Checkbox
          checked={allOnPageSelected}
          onCheckedChange={toggleAll}
          aria-label="Select all leads"
        />
        <span className="text-xs text-gray-500">
          {someSelected
            ? `${selectedIds.size} selected`
            : "Select all"}
        </span>
      </div>

      {/* Select all matching banner */}
      {allOnPageSelected && hasMorePages && !allMatchingSelected && (
        <div className="mb-3 rounded-lg bg-blue-50 px-4 py-2 text-center text-sm text-blue-700">
          All {leads.length} leads on this page are selected.{" "}
          <button
            onClick={selectAllMatching}
            disabled={loadingAll}
            className="font-semibold underline hover:text-blue-900 disabled:opacity-50"
          >
            {loadingAll ? "Loading..." : `Select all ${totalCount} leads matching this filter`}
          </button>
        </div>
      )}
      {allMatchingSelected && (
        <div className="mb-3 rounded-lg bg-blue-50 px-4 py-2 text-center text-sm text-blue-700">
          All {selectedIds.size} leads matching this filter are selected.{" "}
          <button
            onClick={clearSelection}
            className="font-semibold underline hover:text-blue-900"
          >
            Clear selection
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {leads.map((lead) => {
          const isSelected = selectedIds.has(lead.id);
          return (
            <Card
              key={lead.id}
              className={`border-gray-200 shadow-sm transition-all hover:border-gray-300 hover:shadow-md ${
                isSelected ? "ring-2 ring-blue-500 border-blue-300" : ""
              }`}
            >
              <CardContent className="p-5">
                <div className="flex items-start gap-3">
                  {/* Checkbox */}
                  <div
                    className="pt-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleOne(lead.id)}
                      aria-label={`Select ${lead.firstName} ${lead.lastName}`}
                    />
                  </div>

                  {/* Card content — clickable to navigate */}
                  <Link
                    href={`/leads/${lead.id}`}
                    className="min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="flex items-start justify-between">
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-semibold text-gray-900">
                          {lead.firstName} {lead.lastName}
                        </h3>
                        <p className="mt-0.5 truncate text-xs text-gray-500">
                          {lead.title || "No title"}
                        </p>
                      </div>
                      <div className="ml-3 flex items-center gap-1.5">
                        <TierBadge tier={lead.tier} />
                        {getTimingIcon(lead.timingScore)}
                        {lead.icpScore != null && (
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                            {Math.round(lead.icpScore)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center gap-1.5 text-xs text-gray-500">
                      <Building2 className="h-3.5 w-3.5 text-gray-400" />
                      <span className="truncate">{lead.companyName}</span>
                    </div>

                    {lead.email && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-500">
                        <Mail className="h-3.5 w-3.5 text-gray-400" />
                        <span className="truncate">{lead.email}</span>
                      </div>
                    )}

                    <div className="mt-3 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        {getStatusBadge(lead.status)}
                        {lead.closeLeadId && (
                          <Badge
                            variant="outline"
                            className="text-xs border-emerald-200 text-emerald-600"
                          >
                            CRM
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-xs text-gray-400">
                          {new Date(lead.createdAt).toLocaleDateString()}
                        </span>
                        <PushToOutreachButton
                          leadId={lead.id}
                          alreadyPushed={lead.outreachPushed}
                          compact
                        />
                        <SearchExclusionButtons
                          leadId={lead.id}
                          exclusion={(lead.searchExclusion as "DO_NOT_SEARCH" | "WRONG_ICP" | null) ?? null}
                        />
                      </div>
                    </div>
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Bulk Action Bar */}
      {someSelected && (
        <BulkActionBar
          selectedIds={selectedIds}
          leads={leads}
          onClear={clearSelection}
          onComplete={() => {
            clearSelection();
            router.refresh();
          }}
        />
      )}
    </>
  );
}
