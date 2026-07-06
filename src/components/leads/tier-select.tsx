"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";

const TIERS = ["A", "B", "C"] as const;
type Tier = (typeof TIERS)[number];

const ACTIVE_STYLES: Record<Tier, string> = {
  A: "bg-emerald-600 text-white border-emerald-600",
  B: "bg-amber-500 text-white border-amber-500",
  C: "bg-gray-500 text-white border-gray-500",
};

interface TierSelectProps {
  leadId: string;
  tier: string | null;
}

/**
 * A/B/C priority tier picker. The chosen tier becomes the Priority column
 * when the lead is pushed to the outreach sheet; clicking the active tier
 * clears it back to the score-derived default.
 */
export function TierSelect({ leadId, tier: initialTier }: TierSelectProps) {
  const [tier, setTier] = useState<string | null>(initialTier);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  const save = async (next: Tier) => {
    const value = tier === next ? null : next;
    const previous = tier;
    setTier(value);
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier: value }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to update tier");
      }
      toast.success(value ? `Tier set to ${value}` : "Tier cleared (auto from ICP score)");
      router.refresh();
    } catch (error) {
      setTier(previous);
      toast.error(error instanceof Error ? error.message : "Failed to update tier");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="flex items-center gap-1"
      title="Priority tier — becomes the Priority column on the outreach sheet. Click the active tier to clear it."
    >
      <span className="mr-0.5 text-xs font-medium uppercase text-gray-400">
        Tier
      </span>
      {TIERS.map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => save(t)}
          disabled={saving}
          className={`h-6 w-6 rounded border text-xs font-semibold transition-colors disabled:opacity-60 ${
            tier === t
              ? ACTIVE_STYLES[t]
              : "border-gray-200 bg-white text-gray-500 hover:border-gray-300 hover:text-gray-900"
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
