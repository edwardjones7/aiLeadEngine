import { Eye, Mail, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge, type LeadStatus } from "@/components/shared/status-badge";
import { IcpScoreBadge } from "@/components/leads/icp-score-badge";

interface LeadCardProps {
  id: string;
  name: string;
  title: string;
  company: string;
  icpScore: number;
  timing?: "hot" | "warm" | "nurture";
  status: LeadStatus;
  companyBrief?: string;
  painSignals?: string[];
  onView?: (id: string) => void;
  onGenerateSequence?: (id: string) => void;
  onReject?: (id: string) => void;
  className?: string;
}

export function LeadCard({
  id,
  name,
  title,
  company,
  icpScore,
  timing,
  status,
  companyBrief,
  painSignals,
  onView,
  onGenerateSequence,
  onReject,
  className,
}: LeadCardProps) {
  return (
    <Card
      className={cn(
        "border-gray-200 bg-surface shadow-sm transition-shadow hover:shadow-md",
        className
      )}
    >
      <CardContent className="p-5">
        {/* Top row: name & score */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-semibold text-gray-900">
              {name}
            </h3>
            <p className="mt-0.5 truncate text-sm text-gray-500">
              {title} at {company}
            </p>
          </div>
          <IcpScoreBadge score={icpScore} timing={timing} />
        </div>

        {/* Status */}
        <div className="mt-3">
          <StatusBadge status={status} />
        </div>

        {/* Company brief */}
        {companyBrief && (
          <p className="mt-3 line-clamp-2 text-sm text-gray-600">
            {companyBrief}
          </p>
        )}

        {/* Pain signals */}
        {painSignals && painSignals.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {painSignals.map((signal) => (
              <span
                key={signal}
                className="inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
              >
                {signal}
              </span>
            ))}
          </div>
        )}

        {/* Actions */}
        <div className="mt-4 flex items-center gap-2 border-t border-gray-100 pt-4">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onView?.(id)}
            className="h-8 text-xs"
          >
            <Eye className="mr-1.5 h-3.5 w-3.5" />
            View
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onGenerateSequence?.(id)}
            className="h-8 text-xs"
          >
            <Mail className="mr-1.5 h-3.5 w-3.5" />
            Generate Sequence
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onReject?.(id)}
            className="ml-auto h-8 text-xs text-gray-400 hover:text-red-600"
          >
            <XCircle className="mr-1.5 h-3.5 w-3.5" />
            Reject
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
