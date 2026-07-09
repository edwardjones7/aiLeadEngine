"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { BookmarkCheck, Ban, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Exclusion = "DO_NOT_SEARCH" | "WRONG_ICP" | null;

interface SearchExclusionButtonsProps {
  leadId: string;
  exclusion: Exclusion;
}

/**
 * Two compact toggles per lead:
 *  - Keep (bookmark): good-fit lead we already know — discovery never
 *    re-pulls it. Stays on the main list.
 *  - Wrong ICP (ban): total mismatch — moves to the Wrong ICP list and
 *    discovery never re-pulls it.
 * Clicking the active one clears the flag.
 */
export function SearchExclusionButtons({
  leadId,
  exclusion: initial,
}: SearchExclusionButtonsProps) {
  const [exclusion, setExclusion] = useState<Exclusion>(initial);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  const save = async (next: Exclusion) => {
    const previous = exclusion;
    setExclusion(next);
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ searchExclusion: next }),
      });
      if (!res.ok) throw new Error();
      toast.success(
        next === "WRONG_ICP"
          ? "Moved to Wrong ICP — won't be pulled again"
          : next === "DO_NOT_SEARCH"
            ? "Kept — won't be pulled again"
            : "Flag cleared"
      );
      router.refresh();
    } catch {
      setExclusion(previous);
      toast.error("Couldn't update the lead");
    } finally {
      setSaving(false);
    }
  };

  const toggle = (value: Exclusion) => {
    void save(exclusion === value ? null : value);
  };

  return (
    <span className="inline-flex items-center">
      <Button
        size="sm"
        variant="ghost"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggle("DO_NOT_SEARCH");
        }}
        disabled={saving}
        title={
          exclusion === "DO_NOT_SEARCH"
            ? "Kept — excluded from future searches. Click to clear."
            : "Keep: in our ICP, don't pull this one again"
        }
        className={`h-7 w-7 p-0 ${
          exclusion === "DO_NOT_SEARCH"
            ? "text-emerald-600 hover:text-emerald-700"
            : "text-gray-400 hover:text-gray-700"
        }`}
      >
        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <BookmarkCheck className="h-3.5 w-3.5" />
        )}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggle("WRONG_ICP");
        }}
        disabled={saving}
        title={
          exclusion === "WRONG_ICP"
            ? "On the Wrong ICP list. Click to restore."
            : "Wrong ICP: junk — move off the list, never pull again"
        }
        className={`h-7 w-7 p-0 ${
          exclusion === "WRONG_ICP"
            ? "text-red-600 hover:text-red-700"
            : "text-gray-400 hover:text-red-600"
        }`}
      >
        <Ban className="h-3.5 w-3.5" />
      </Button>
    </span>
  );
}
