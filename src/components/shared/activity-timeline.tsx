import { formatDistanceToNow } from "date-fns";
import {
  Mail,
  MessageSquare,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  Zap,
  Target,
  Clock,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type ActivityType =
  | "email_sent"
  | "email_opened"
  | "reply_received"
  | "lead_created"
  | "lead_qualified"
  | "lead_rejected"
  | "sequence_started"
  | "meeting_booked"
  | "status_change"
  | "enrichment_complete"
  | "general";

interface Activity {
  id: string;
  type: ActivityType;
  description: string;
  timestamp: Date | string;
  metadata?: Record<string, string>;
}

interface ActivityTimelineProps {
  activities: Activity[];
  className?: string;
}

const activityConfig: Record<ActivityType, { icon: LucideIcon; color: string }> = {
  email_sent:           { icon: Mail,          color: "bg-blue-500" },
  email_opened:         { icon: Mail,          color: "bg-cyan-500" },
  reply_received:       { icon: MessageSquare, color: "bg-orange-500" },
  lead_created:         { icon: UserPlus,      color: "bg-green-500" },
  lead_qualified:       { icon: CheckCircle2,  color: "bg-emerald-500" },
  lead_rejected:        { icon: AlertCircle,   color: "bg-red-500" },
  sequence_started:     { icon: Zap,           color: "bg-purple-500" },
  meeting_booked:       { icon: Target,        color: "bg-green-600" },
  status_change:        { icon: Clock,         color: "bg-gray-500" },
  enrichment_complete:  { icon: CheckCircle2,  color: "bg-indigo-500" },
  general:              { icon: Clock,         color: "bg-gray-400" },
};

export function ActivityTimeline({ activities, className }: ActivityTimelineProps) {
  if (activities.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-gray-400">
        No activity yet.
      </p>
    );
  }

  return (
    <div className={cn("flow-root", className)}>
      <ul className="-mb-8">
        {activities.map((activity, idx) => {
          const config = activityConfig[activity.type] ?? activityConfig.general;
          const Icon = config.icon;
          const isLast = idx === activities.length - 1;
          const timestamp =
            typeof activity.timestamp === "string"
              ? new Date(activity.timestamp)
              : activity.timestamp;

          return (
            <li key={activity.id}>
              <div className="relative pb-8">
                {/* Connector line */}
                {!isLast && (
                  <span
                    className="absolute left-[15px] top-8 -ml-px h-full w-0.5 bg-gray-200"
                    aria-hidden="true"
                  />
                )}

                <div className="relative flex items-start gap-3">
                  {/* Dot */}
                  <div
                    className={cn(
                      "flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full ring-4 ring-white",
                      config.color
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 text-white" />
                  </div>

                  {/* Content */}
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="text-sm text-gray-700">{activity.description}</p>
                    <p className="mt-0.5 text-xs text-gray-400">
                      {formatDistanceToNow(timestamp, { addSuffix: true })}
                    </p>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export type { Activity, ActivityType };
