"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";

const TIERS = ["A", "B", "C"] as const;
type Tier = (typeof TIERS)[number];

const ACTIVE_STYLES: Record<Tier, string> = {
  A: "bg-emerald-600 text-white",
  B: "bg-amber-500 text-white",
  C: "bg-gray-500 text-white",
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
      className="inline-flex shrink-0 items-center divide-x divide-gray-200 self-center overflow-hidden rounded-full border border-gray-200"
      title="Priority tier — becomes the Priority column on the outreach sheet. Click the active tier to clear it."
    >
      {TIERS.map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => save(t)}
          disabled={saving}
          className={`px-2 py-0.5 text-xs font-semibold leading-normal transition-colors disabled:opacity-60 ${
            tier === t
              ? ACTIVE_STYLES[t]
              : "bg-white text-gray-400 hover:bg-gray-50 hover:text-gray-700"
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
