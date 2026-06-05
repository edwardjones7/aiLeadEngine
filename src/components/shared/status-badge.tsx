import { cn } from "@/lib/utils";

type LeadStatus =
  | "DISCOVERED"
  | "SCORING"
  | "QUALIFIED"
  | "DISQUALIFIED"
  | "ENRICHING"
  | "ENRICHED"
  | "SEQUENCED"
  | "DEPLOYED"
  | "REPLIED"
  | "MEETING_BOOKED"
  | "NURTURE"
  | "REJECTED"
  | "ARCHIVED";

type SequenceStatus =
  | "DRAFT"
  | "APPROVED"
  | "DEPLOYED"
  | "PAUSED"
  | "COMPLETED"
  | "CANCELLED";

type Status = LeadStatus | SequenceStatus;

const leadStatusColors: Record<LeadStatus, { bg: string; text: string; dot: string }> = {
  DISCOVERED:     { bg: "bg-gray-50",    text: "text-gray-700",    dot: "bg-gray-400" },
  SCORING:        { bg: "bg-blue-50",    text: "text-blue-700",    dot: "bg-blue-400" },
  QUALIFIED:      { bg: "bg-indigo-50",  text: "text-indigo-700",  dot: "bg-indigo-400" },
  DISQUALIFIED:   { bg: "bg-red-50",     text: "text-red-700",     dot: "bg-red-400" },
  ENRICHING:      { bg: "bg-yellow-50",  text: "text-yellow-700",  dot: "bg-yellow-400" },
  ENRICHED:       { bg: "bg-emerald-50", text: "text-emerald-700", dot: "bg-emerald-400" },
  SEQUENCED:      { bg: "bg-purple-50",  text: "text-purple-700",  dot: "bg-purple-400" },
  DEPLOYED:       { bg: "bg-blue-50",    text: "text-blue-700",    dot: "bg-blue-400" },
  REPLIED:        { bg: "bg-orange-50",  text: "text-orange-700",  dot: "bg-orange-400" },
  MEETING_BOOKED: { bg: "bg-green-50",   text: "text-green-700",   dot: "bg-green-400" },
  NURTURE:        { bg: "bg-cyan-50",    text: "text-cyan-700",    dot: "bg-cyan-400" },
  REJECTED:       { bg: "bg-red-50",     text: "text-red-700",     dot: "bg-red-400" },
  ARCHIVED:       { bg: "bg-gray-50",    text: "text-gray-700",    dot: "bg-gray-400" },
};

const sequenceStatusColors: Record<SequenceStatus, { bg: string; text: string; dot: string }> = {
  DRAFT:     { bg: "bg-gray-50",    text: "text-gray-700",    dot: "bg-gray-400" },
  APPROVED:  { bg: "bg-blue-50",    text: "text-blue-700",    dot: "bg-blue-400" },
  DEPLOYED:  { bg: "bg-green-50",   text: "text-green-700",   dot: "bg-green-400" },
  PAUSED:    { bg: "bg-yellow-50",  text: "text-yellow-700",  dot: "bg-yellow-400" },
  COMPLETED: { bg: "bg-emerald-50", text: "text-emerald-700", dot: "bg-emerald-400" },
  CANCELLED: { bg: "bg-red-50",     text: "text-red-700",     dot: "bg-red-400" },
};

const allColors = { ...leadStatusColors, ...sequenceStatusColors };

interface StatusBadgeProps {
  status: Status;
  className?: string;
}

function formatStatus(status: string): string {
  return status
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const colors = allColors[status] ?? {
    bg: "bg-gray-50",
    text: "text-gray-700",
    dot: "bg-gray-400",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
        colors.bg,
        colors.text,
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", colors.dot)} />
      {formatStatus(status)}
    </span>
  );
}

export type { LeadStatus, SequenceStatus, Status };
