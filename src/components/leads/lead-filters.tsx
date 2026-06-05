"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface LeadFiltersProps {
  onFiltersChange?: (filters: LeadFilterValues) => void;
  onSearchChange?: (search: string) => void;
  onQuickViewChange?: (view: QuickView) => void;
  teamMembers?: { id: string; name: string }[];
}

interface LeadFilterValues {
  status: string;
  scoreRange: string;
  timing: string;
  source: string;
  industry: string;
  assignedTo: string;
}

type QuickView =
  | "all"
  | "my_queue"
  | "strike_zone"
  | "hot"
  | "needs_review"
  | "replied";

const quickViews: { value: QuickView; label: string }[] = [
  { value: "all", label: "All" },
  { value: "my_queue", label: "My Queue" },
  { value: "strike_zone", label: "Strike Zone" },
  { value: "hot", label: "Hot" },
  { value: "needs_review", label: "Needs Review" },
  { value: "replied", label: "Replied" },
];

const statusOptions = [
  { value: "all", label: "All Statuses" },
  { value: "DISCOVERED", label: "Discovered" },
  { value: "SCORING", label: "Scoring" },
  { value: "QUALIFIED", label: "Qualified" },
  { value: "DISQUALIFIED", label: "Disqualified" },
  { value: "ENRICHING", label: "Enriching" },
  { value: "ENRICHED", label: "Enriched" },
  { value: "SEQUENCED", label: "Sequenced" },
  { value: "DEPLOYED", label: "Deployed" },
  { value: "REPLIED", label: "Replied" },
  { value: "MEETING_BOOKED", label: "Meeting Booked" },
  { value: "NURTURE", label: "Nurture" },
  { value: "REJECTED", label: "Rejected" },
  { value: "ARCHIVED", label: "Archived" },
];

const scoreRangeOptions = [
  { value: "all", label: "All Scores" },
  { value: "81-100", label: "81 - 100 (Excellent)" },
  { value: "61-80", label: "61 - 80 (Good)" },
  { value: "41-60", label: "41 - 60 (Fair)" },
  { value: "0-40", label: "0 - 40 (Low)" },
];

const timingOptions = [
  { value: "all", label: "All Timing" },
  { value: "hot", label: "Hot" },
  { value: "warm", label: "Warm" },
  { value: "nurture", label: "Nurture" },
];

const sourceOptions = [
  { value: "all", label: "All Sources" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "apollo", label: "Apollo" },
  { value: "website", label: "Website" },
  { value: "referral", label: "Referral" },
  { value: "import", label: "Import" },
];

const industryOptions = [
  { value: "all", label: "All Industries" },
  { value: "saas", label: "SaaS" },
  { value: "fintech", label: "Fintech" },
  { value: "healthcare", label: "Healthcare" },
  { value: "ecommerce", label: "E-commerce" },
  { value: "enterprise", label: "Enterprise" },
  { value: "other", label: "Other" },
];

export function LeadFilters({
  onFiltersChange,
  onSearchChange,
  onQuickViewChange,
  teamMembers = [],
}: LeadFiltersProps) {
  const [activeView, setActiveView] = useState<QuickView>("all");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<LeadFilterValues>({
    status: "all",
    scoreRange: "all",
    timing: "all",
    source: "all",
    industry: "all",
    assignedTo: "all",
  });

  const handleQuickView = (view: QuickView) => {
    setActiveView(view);
    onQuickViewChange?.(view);
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    onSearchChange?.(value);
  };

  const updateFilter = (key: keyof LeadFilterValues, value: string) => {
    const updated = { ...filters, [key]: value };
    setFilters(updated);
    onFiltersChange?.(updated);
  };

  return (
    <div className="space-y-4">
      {/* Quick view buttons */}
      <div className="flex items-center gap-1">
        {quickViews.map((view) => (
          <Button
            key={view.value}
            variant={activeView === view.value ? "default" : "ghost"}
            size="sm"
            onClick={() => handleQuickView(view.value)}
            className={cn(
              "h-8 rounded-full px-3 text-xs",
              activeView === view.value
                ? "bg-blue-600 text-white hover:bg-blue-700"
                : "text-gray-600 hover:bg-gray-100"
            )}
          >
            {view.label}
          </Button>
        ))}
      </div>

      {/* Search and filters row */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder="Search leads by name, company, or email..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="h-9 pl-9 text-sm"
          />
        </div>

        {/* Status filter */}
        <Select
          value={filters.status}
          onValueChange={(val) => updateFilter("status", val)}
        >
          <SelectTrigger className="h-9 w-[160px] text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            {statusOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Score range */}
        <Select
          value={filters.scoreRange}
          onValueChange={(val) => updateFilter("scoreRange", val)}
        >
          <SelectTrigger className="h-9 w-[180px] text-sm">
            <SelectValue placeholder="Score Range" />
          </SelectTrigger>
          <SelectContent>
            {scoreRangeOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Timing */}
        <Select
          value={filters.timing}
          onValueChange={(val) => updateFilter("timing", val)}
        >
          <SelectTrigger className="h-9 w-[140px] text-sm">
            <SelectValue placeholder="Timing" />
          </SelectTrigger>
          <SelectContent>
            {timingOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Source */}
        <Select
          value={filters.source}
          onValueChange={(val) => updateFilter("source", val)}
        >
          <SelectTrigger className="h-9 w-[150px] text-sm">
            <SelectValue placeholder="Source" />
          </SelectTrigger>
          <SelectContent>
            {sourceOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Industry */}
        <Select
          value={filters.industry}
          onValueChange={(val) => updateFilter("industry", val)}
        >
          <SelectTrigger className="h-9 w-[160px] text-sm">
            <SelectValue placeholder="Industry" />
          </SelectTrigger>
          <SelectContent>
            {industryOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Assigned To */}
        <Select
          value={filters.assignedTo}
          onValueChange={(val) => updateFilter("assignedTo", val)}
        >
          <SelectTrigger className="h-9 w-[160px] text-sm">
            <SelectValue placeholder="Assigned To" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Members</SelectItem>
            {teamMembers.map((member) => (
              <SelectItem key={member.id} value={member.id}>
                {member.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

export type { LeadFilterValues, QuickView };
