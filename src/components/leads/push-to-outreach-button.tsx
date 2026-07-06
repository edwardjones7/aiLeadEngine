"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { FileSpreadsheet, Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PushToOutreachButtonProps {
  leadId: string;
  /** Whether this lead already has an outreach-sheet push logged */
  alreadyPushed?: boolean;
  /** Compact icon-only rendering for table rows */
  compact?: boolean;
}

export function PushToOutreachButton({
  leadId,
  alreadyPushed = false,
  compact = false,
}: PushToOutreachButtonProps) {
  const [loading, setLoading] = useState(false);
  const [pushed, setPushed] = useState(alreadyPushed);
  const router = useRouter();

  const push = async (force = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/leads/${leadId}/push-to-outreach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const data = await res.json();

      if (res.status === 409 && data.alreadyPushed) {
        setPushed(true);
        const pushedAt = data.pushedAt
          ? new Date(data.pushedAt).toLocaleDateString()
          : "before";
        if (
          window.confirm(
            `This lead was already pushed to the outreach sheet (${pushedAt}). Push again as a new row?`
          )
        ) {
          await push(true);
        }
        return;
      }

      if (!res.ok) {
        toast.error(data.error || "Failed to push lead to outreach sheet");
        return;
      }

      setPushed(true);
      toast.success("Lead added to the outreach sheet");
      router.refresh();
    } catch {
      toast.error("Network error while pushing to outreach sheet");
    } finally {
      setLoading(false);
    }
  };

  if (compact) {
    return (
      <Button
        size="sm"
        variant="ghost"
        onClick={(e) => {
          // The compact button can sit inside a linked card/row
          e.preventDefault();
          e.stopPropagation();
          push();
        }}
        disabled={loading}
        title={
          pushed
            ? "Already on the outreach sheet — click to push again"
            : "Push to outreach sheet for cold calling"
        }
        className={`h-7 w-7 p-0 ${
          pushed
            ? "text-emerald-600 hover:text-emerald-700"
            : "text-gray-400 hover:text-gray-700"
        }`}
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : pushed ? (
          <Check className="h-3.5 w-3.5" />
        ) : (
          <FileSpreadsheet className="h-3.5 w-3.5" />
        )}
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => push()}
      disabled={loading}
      className={pushed ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50" : ""}
    >
      {loading ? (
        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
      ) : pushed ? (
        <Check className="mr-2 h-3.5 w-3.5" />
      ) : (
        <FileSpreadsheet className="mr-2 h-3.5 w-3.5" />
      )}
      {pushed ? "On Call List" : "Push to Outreach"}
    </Button>
  );
}
