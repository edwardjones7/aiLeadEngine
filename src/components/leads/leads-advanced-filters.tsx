"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import {
  SlidersHorizontal,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  X,
  Flame,
  Sun,
  Snowflake,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { LEAD_SOURCES, TIMING_SCORES } from "@/lib/constants";
import { useState } from "react";

interface LeadsAdvancedFiltersProps {
  currentSource: string | null;
  currentTiming: string | null;
  currentScoreMin: number | null;
  currentScoreMax: number | null;
  currentSortBy: string;
  currentSortOrder: string;
  activeFilterCount: number;
}

export function LeadsAdvancedFilters({
  currentSource,
  currentTiming,
  currentScoreMin,
  currentScoreMax,
  currentSortBy,
  currentSortOrder,
  activeFilterCount,
}: LeadsAdvancedFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);

  const applyFilter = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
    params.set("page", "1");
    router.push(`${pathname}?${params.toString()}`);
  };

  const applyScoreRange = (min: number, max: number) => {
    const params = new URLSearchParams(searchParams.toString());
    if (min > 0) {
      params.set("scoreMin", String(min));
    } else {
      params.delete("scoreMin");
    }
    if (max < 100) {
      params.set("scoreMax", String(max));
    } else {
      params.delete("scoreMax");
    }
    params.set("page", "1");
    router.push(`${pathname}?${params.toString()}`);
  };

  const applySort = (sortBy: string, sortOrder: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (sortBy !== "createdAt") {
      params.set("sortBy", sortBy);
    } else {
      params.delete("sortBy");
    }
    if (sortOrder !== "desc") {
      params.set("sortOrder", sortOrder);
    } else {
      params.delete("sortOrder");
    }
    router.push(`${pathname}?${params.toString()}`);
  };

  const clearAllFilters = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("source");
    params.delete("timing");
    params.delete("scoreMin");
    params.delete("scoreMax");
    params.delete("batch");
    params.delete("sortBy");
    params.delete("sortOrder");
    params.set("page", "1");
    router.push(`${pathname}?${params.toString()}`);
    setOpen(false);
  };

  const timingIcons: Record<string, React.ReactNode> = {
    hot: <Flame className="h-3.5 w-3.5 text-red-500" />,
    warm: <Sun className="h-3.5 w-3.5 text-amber-500" />,
    nurture: <Snowflake className="h-3.5 w-3.5 text-blue-400" />,
  };

  const scoreMin = currentScoreMin ?? 0;
  const scoreMax = currentScoreMax ?? 100;

  return (
    <div className="flex items-center gap-2">
      {/* Quick timing filters */}
      <div className="flex items-center gap-1">
        {TIMING_SCORES.map((t) => {
          const isActive = currentTiming === t.value;
          return (
            <Button
              key={t.value}
              variant={isActive ? "secondary" : "ghost"}
              size="sm"
              className={`h-8 px-2 text-xs gap-1 ${isActive ? "bg-gray-100" : ""}`}
              onClick={() => applyFilter("timing", isActive ? null : t.value)}
              title={t.description}
            >
              {timingIcons[t.value]}
              {t.label}
            </Button>
          );
        })}
      </div>

      {/* Sort toggle */}
      <div className="flex items-center gap-1 border-l border-gray-200 pl-2">
        <Select
          value={currentSortBy}
          onValueChange={(v) => applySort(v, currentSortOrder)}
        >
          <SelectTrigger className="h-8 w-[120px] text-xs">
            <ArrowUpDown className="mr-1 h-3.5 w-3.5" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="createdAt">Date Added</SelectItem>
            <SelectItem value="icpScore">ICP Score</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() =>
            applySort(currentSortBy, currentSortOrder === "desc" ? "asc" : "desc")
          }
          title={currentSortOrder === "desc" ? "Sort ascending" : "Sort descending"}
        >
          {currentSortOrder === "desc" ? (
            <ArrowDown className="h-3.5 w-3.5" />
          ) : (
            <ArrowUp className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>

      {/* Advanced filters popover */}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filters
            {activeFilterCount > 0 && (
              <Badge className="ml-1 h-5 w-5 rounded-full p-0 text-[10px] flex items-center justify-center">
                {activeFilterCount}
              </Badge>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80" align="end">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-medium">Advanced Filters</h4>
              {activeFilterCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs text-gray-500"
                  onClick={clearAllFilters}
                >
                  <X className="mr-1 h-3 w-3" />
                  Clear all
                </Button>
              )}
            </div>

            <Separator />

            {/* Source Filter */}
            <div className="space-y-2">
              <Label className="text-xs font-medium text-gray-500">
                Lead Source
              </Label>
              <Select
                value={currentSource || "all"}
                onValueChange={(v) => {
                  applyFilter("source", v === "all" ? null : v);
                }}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="All Sources" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sources</SelectItem>
                  {LEAD_SOURCES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Score Range */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-medium text-gray-500">
                  ICP Score Range
                </Label>
                <span className="text-xs text-gray-400">
                  {scoreMin} – {scoreMax}
                </span>
              </div>
              <Slider
                min={0}
                max={100}
                step={5}
                value={[scoreMin, scoreMax]}
                onValueCommit={(value: number[]) => {
                  applyScoreRange(value[0], value[1]);
                }}
                className="py-2"
              />
              <div className="flex justify-between text-[10px] text-gray-400">
                <span>0</span>
                <span>25</span>
                <span>50</span>
                <span>75</span>
                <span>100</span>
              </div>
            </div>

            <Separator />

            {/* Active filters summary */}
            {activeFilterCount > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {currentSource && (
                  <Badge variant="secondary" className="text-xs gap-1">
                    Source: {LEAD_SOURCES.find((s) => s.value === currentSource)?.label}
                    <button onClick={() => applyFilter("source", null)}>
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                )}
                {currentTiming && (
                  <Badge variant="secondary" className="text-xs gap-1">
                    Timing: {currentTiming}
                    <button onClick={() => applyFilter("timing", null)}>
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                )}
                {(currentScoreMin !== null || currentScoreMax !== null) && (scoreMin > 0 || scoreMax < 100) && (
                  <Badge variant="secondary" className="text-xs gap-1">
                    Score: {scoreMin}–{scoreMax}
                    <button onClick={() => applyScoreRange(0, 100)}>
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                )}
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
