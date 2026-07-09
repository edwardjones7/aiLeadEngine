"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { FileSpreadsheet, Loader2, Check, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface RepOption {
  id: string;
  name: string;
}

interface PushToOutreachButtonProps {
  leadId: string;
  /** Whether this lead already has an outreach-sheet push logged */
  alreadyPushed?: boolean;
  /** Compact icon-only rendering for table rows */
  compact?: boolean;
}

/**
 * Two side-by-side actions:
 *  - "Push to Outreach" — straight onto the house list (Eddie's sheet).
 *  - "Push to Team" — pick which rep's portal sheet the lead lands on.
 */
export function PushToOutreachButton({
  leadId,
  alreadyPushed = false,
  compact = false,
}: PushToOutreachButtonProps) {
  const [loading, setLoading] = useState(false);
  const [pushed, setPushed] = useState(alreadyPushed);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [reps, setReps] = useState<RepOption[] | null>(null);
  const [selectedRep, setSelectedRep] = useState<string>("");
  const router = useRouter();

  const push = async (repId: string | null, force = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/leads/${leadId}/push-to-outreach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force, repId: repId || undefined }),
      });
      const data = await res.json();

      if (res.status === 409 && data.alreadyPushed) {
        setPushed(true);
        const pushedAt = data.pushedAt
          ? new Date(data.pushedAt).toLocaleDateString()
          : "before";
        if (
          window.confirm(
            `${data.error || "This lead is already on that sheet"} (${pushedAt}). Push again as a new row?`
          )
        ) {
          await push(repId, true);
        }
        return;
      }

      if (!res.ok) {
        toast.error(data.error || "Failed to push lead to outreach sheet");
        return;
      }

      setPushed(true);
      setDialogOpen(false);
      const repName = reps?.find((r) => r.id === repId)?.name;
      toast.success(
        repName
          ? `Lead added to ${repName}'s outreach sheet`
          : "Lead added to the outreach sheet"
      );
      router.refresh();
    } catch {
      toast.error("Network error while pushing to outreach sheet");
    } finally {
      setLoading(false);
    }
  };

  /** Open the team dialog, loading the rep list once. */
  const openTeamPush = async () => {
    let available = reps;
    if (available === null) {
      setLoading(true);
      try {
        const res = await fetch("/api/reps");
        available = res.ok ? await res.json() : [];
      } catch {
        available = [];
      } finally {
        setLoading(false);
      }
      setReps(available);
    }

    if (!available || available.length === 0) {
      toast.error("No reps yet — add them under Admin > Sales Reps");
      return;
    }
    setSelectedRep(available[0].id);
    setDialogOpen(true);
  };

  const buttons = compact ? (
    <span className="inline-flex items-center">
      <Button
        size="sm"
        variant="ghost"
        onClick={(e) => {
          // The compact buttons can sit inside a linked card/row
          e.preventDefault();
          e.stopPropagation();
          void push(null);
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
      <Button
        size="sm"
        variant="ghost"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void openTeamPush();
        }}
        disabled={loading}
        title="Push to a team member's sheet"
        className="h-7 w-7 p-0 text-gray-400 hover:text-gray-700"
      >
        <Users className="h-3.5 w-3.5" />
      </Button>
    </span>
  ) : (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => void push(null)}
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
      <Button
        variant="outline"
        size="sm"
        onClick={() => void openTeamPush()}
        disabled={loading}
      >
        <Users className="mr-2 h-3.5 w-3.5" />
        Push to Team
      </Button>
    </span>
  );

  return (
    <>
      {buttons}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent
          className="sm:max-w-sm"
          onClick={(e) => e.stopPropagation()}
        >
          <DialogHeader>
            <DialogTitle>Push to Team</DialogTitle>
            <DialogDescription>
              Pick whose sheet this lead lands on.
            </DialogDescription>
          </DialogHeader>
          <Select value={selectedRep} onValueChange={setSelectedRep}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(reps ?? []).map((rep) => (
                <SelectItem key={rep.id} value={rep.id}>
                  {rep.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void push(selectedRep)}
              disabled={loading || !selectedRep}
            >
              {loading ? (
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Users className="mr-2 h-3.5 w-3.5" />
              )}
              Push
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
