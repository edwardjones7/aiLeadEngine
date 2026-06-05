"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface BatchOption {
  id: string;
  name: string;
  type: string;
  leadCount: number;
  createdAt: string;
}

interface BatchFilterProps {
  batches: BatchOption[];
  currentBatchId: string | null;
}

export function BatchFilter({ batches, currentBatchId }: BatchFilterProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const handleChange = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === "all") {
      params.delete("batch");
    } else {
      params.set("batch", value);
    }
    params.set("page", "1");
    router.push(`${pathname}?${params.toString()}`);
  };

  if (batches.length === 0) return null;

  return (
    <Select value={currentBatchId || "all"} onValueChange={handleChange}>
      <SelectTrigger className="w-[220px] h-9">
        <SelectValue placeholder="All Batches" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All Batches</SelectItem>
        {batches.map((batch) => (
          <SelectItem key={batch.id} value={batch.id}>
            <span className="flex items-center gap-2">
              <span className="truncate max-w-[150px]">{batch.name}</span>
              <span className="text-xs text-gray-400">({batch.leadCount})</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
