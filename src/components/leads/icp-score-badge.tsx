import { Flame, Sun, Snowflake } from "lucide-react";
import { cn } from "@/lib/utils";

interface IcpScoreBadgeProps {
  score: number;
  timing?: "hot" | "warm" | "nurture";
  className?: string;
}

function getScoreColor(score: number): {
  bg: string;
  text: string;
  ring: string;
} {
  if (score >= 81) {
    return { bg: "bg-green-50", text: "text-green-700", ring: "ring-green-200" };
  }
  if (score >= 61) {
    return { bg: "bg-blue-50", text: "text-blue-700", ring: "ring-blue-200" };
  }
  if (score >= 41) {
    return { bg: "bg-yellow-50", text: "text-yellow-700", ring: "ring-yellow-200" };
  }
  return { bg: "bg-red-50", text: "text-red-700", ring: "ring-red-200" };
}

const timingConfig = {
  hot: {
    icon: Flame,
    label: "Hot",
    bg: "bg-red-50",
    text: "text-red-600",
  },
  warm: {
    icon: Sun,
    label: "Warm",
    bg: "bg-orange-50",
    text: "text-orange-600",
  },
  nurture: {
    icon: Snowflake,
    label: "Nurture",
    bg: "bg-blue-50",
    text: "text-blue-600",
  },
} as const;

export function IcpScoreBadge({ score, timing, className }: IcpScoreBadgeProps) {
  const scoreColor = getScoreColor(score);
  const timingCfg = timing ? timingConfig[timing] : null;

  return (
    <div className={cn("inline-flex items-center gap-2", className)}>
      {/* Score circle */}
      <div
        className={cn(
          "flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold ring-2",
          scoreColor.bg,
          scoreColor.text,
          scoreColor.ring
        )}
      >
        {score}
      </div>

      {/* Timing badge */}
      {timingCfg && (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
            timingCfg.bg,
            timingCfg.text
          )}
        >
          <timingCfg.icon className="h-3 w-3" />
          {timingCfg.label}
        </span>
      )}
    </div>
  );
}
