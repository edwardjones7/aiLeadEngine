import { Globe } from "lucide-react";
import { classifyWebPresence } from "@/lib/web-presence";

const STYLES: Record<string, string> = {
  website: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
  placeholder: "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100",
  none: "border-gray-200 bg-gray-50 text-gray-500",
};

const COMPACT_LABELS: Record<string, string> = {
  website: "Website",
  placeholder: "Directory",
  none: "None",
};

interface WebPresencePillProps {
  domain: string | null | undefined;
  /** Shorter labels for table rows */
  compact?: boolean;
}

/**
 * Shows what the lead's web presence actually is: their own website (green,
 * links out), a directory/social/placeholder page standing in for one
 * (amber — a core pain signal), or nothing (gray).
 */
export function WebPresencePill({ domain, compact = false }: WebPresencePillProps) {
  const wp = classifyWebPresence(domain);

  const pill = (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${STYLES[wp.kind]}`}
      title={
        wp.kind === "placeholder"
          ? `Relies on ${domain} instead of their own website — a core pain signal`
          : wp.kind === "none"
            ? "No website found — a core pain signal"
            : `Has their own website: ${domain}`
      }
    >
      <Globe className="h-3 w-3" />
      {compact ? COMPACT_LABELS[wp.kind] : wp.label}
    </span>
  );

  if (!wp.url) return pill;
  return (
    <a href={wp.url} target="_blank" rel="noopener noreferrer">
      {pill}
    </a>
  );
}
