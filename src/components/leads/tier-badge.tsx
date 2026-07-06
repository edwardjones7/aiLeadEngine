const TIER_STYLES: Record<string, string> = {
  A: "bg-emerald-600",
  B: "bg-amber-500",
  C: "bg-gray-500",
};

/**
 * Read-only A/B/C priority tier marker for list views. Colors match the
 * TierSelect picker on the lead detail page. Renders nothing when no
 * tier is set.
 */
export function TierBadge({ tier }: { tier: string | null | undefined }) {
  if (!tier || !TIER_STYLES[tier]) return null;
  return (
    <span
      title={`Priority tier ${tier}`}
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${TIER_STYLES[tier]}`}
    >
      {tier}
    </span>
  );
}
