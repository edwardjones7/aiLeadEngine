"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Flame, Sun, Snowflake } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { LEAD_STATUSES } from "@/lib/constants";
import { BulkActionBar } from "./bulk-action-bar";
import { PushToOutreachButton } from "./push-to-outreach-button";
import { SearchExclusionButtons } from "./search-exclusion-buttons";
import { TierBadge } from "./tier-badge";
import { WebPresencePill } from "./web-presence-pill";

// ============================================================
// Types
// ============================================================

export interface SerializedLead {
  id: string;
  firstName: string;
  lastName: string;
  companyName: string;
  companyDomain: string | null;
  title: string | null;
  email: string | null;
  icpScore: number | null;
  timingScore: string | null;
  status: string;
  source: string;
  batchId: string | null;
  closeLeadId?: string | null;
  closeSyncedAt?: string | null;
  outreachPushed?: boolean;
  tier?: string | null;
  searchExclusion?: string | null;
  createdAt: string;
}

export interface FilterParams {
  status?: string;
  search?: string;
  source?: string;
  timing?: string;
  batch?: string;
}

interface LeadsTableClientProps {
  leads: SerializedLead[];
  totalCount: number;
  filterParams: FilterParams;
}

// ============================================================
// Component
// ============================================================

export function LeadsTableClient({ leads, totalCount, filterParams }: LeadsTableClientProps) {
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
      <Card className="border-gray-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50/50">
                <th className="w-12 px-4 py-3">
                  <Checkbox
                    checked={allOnPageSelected}
                    onCheckedChange={toggleAll}
                    aria-label="Select all leads"
                  />
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  Name
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  Company
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  Web
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  Title
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  Score
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  Timing
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  Status
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  CRM
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-500">
                  Outreach
                </th>
              </tr>
            </thead>
            {allOnPageSelected && hasMorePages && !allMatchingSelected && (
              <tbody>
                <tr>
                  <td colSpan={10} className="bg-blue-50 px-4 py-2 text-center text-sm text-blue-700">
                    All {leads.length} leads on this page are selected.{" "}
                    <button
                      onClick={selectAllMatching}
                      disabled={loadingAll}
                      className="font-semibold underline hover:text-blue-900 disabled:opacity-50"
                    >
                      {loadingAll ? "Loading..." : `Select all ${totalCount} leads matching this filter`}
                    </button>
                  </td>
                </tr>
              </tbody>
            )}
            {allMatchingSelected && (
              <tbody>
                <tr>
                  <td colSpan={10} className="bg-blue-50 px-4 py-2 text-center text-sm text-blue-700">
                    All {selectedIds.size} leads matching this filter are selected.{" "}
                    <button
                      onClick={clearSelection}
                      className="font-semibold underline hover:text-blue-900"
                    >
                      Clear selection
                    </button>
                  </td>
                </tr>
              </tbody>
            )}
            <tbody>
              {leads.map((lead) => {
                const isSelected = selectedIds.has(lead.id);
                return (
                  <tr
                    key={lead.id}
                    className={`border-b border-gray-50 hover:bg-gray-50/50 transition-colors ${
                      isSelected ? "bg-blue-50/50" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => toggleOne(lead.id)}
                        aria-label={`Select ${lead.firstName} ${lead.lastName}`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/leads/${lead.id}`}
                        className="font-medium text-gray-900 hover:text-blue-600"
                      >
                        {lead.firstName} {lead.lastName}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {lead.companyName}
                    </td>
                    <td className="px-4 py-3">
                      <WebPresencePill domain={lead.companyDomain} compact />
                    </td>
                    <td className="px-4 py-3 text-gray-500">
                      {lead.title || "---"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <TierBadge tier={lead.tier} />
                        {lead.icpScore != null ? (
                          <span className="font-medium text-gray-900">
                            {Math.round(lead.icpScore)}
                          </span>
                        ) : (
                          <span className="text-gray-400">---</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        {getTimingIcon(lead.timingScore)}
                        <span className="text-sm capitalize text-gray-600">
                          {lead.timingScore || "---"}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">{getStatusBadge(lead.status)}</td>
                    <td className="px-4 py-3">
                      {lead.closeLeadId ? (
                        <Badge variant="outline" className="text-xs border-emerald-200 text-emerald-600">
                          Synced
                        </Badge>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-0.5">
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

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
