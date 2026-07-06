"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";

const OFFERS = [
  { value: "WEBSITE", label: "Website" },
  { value: "OTHER", label: "Other" },
] as const;

type Offer = (typeof OFFERS)[number]["value"];

interface OfferSelectProps {
  leadId: string;
  offer: string | null;
}

/**
 * Website / Other offer picker — what we'd pitch this lead. Sits under
 * the A/B/C tier picker; clicking the active option clears it.
 */
export function OfferSelect({ leadId, offer: initialOffer }: OfferSelectProps) {
  const [offer, setOffer] = useState<string | null>(initialOffer);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  const save = async (next: Offer) => {
    const value = offer === next ? null : next;
    const previous = offer;
    setOffer(value);
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offer: value }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to update offer");
      }
      const label = OFFERS.find((o) => o.value === value)?.label;
      toast.success(label ? `Offer set to ${label}` : "Offer cleared");
      router.refresh();
    } catch (error) {
      setOffer(previous);
      toast.error(error instanceof Error ? error.message : "Failed to update offer");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="inline-flex shrink-0 items-center divide-x divide-gray-200 self-start overflow-hidden rounded-full border border-gray-200"
      title="Offer — what we'd pitch this lead. Click the active option to clear it."
    >
      {OFFERS.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => save(o.value)}
          disabled={saving}
          className={`px-2 py-0.5 text-xs font-semibold leading-normal transition-colors disabled:opacity-60 ${
            offer === o.value
              ? "bg-violet-600 text-white"
              : "bg-white text-gray-400 hover:bg-gray-50 hover:text-gray-700"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
