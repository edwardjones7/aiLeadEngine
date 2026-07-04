import {
  Building2,
  User,
  Swords,
  Lightbulb,
  AlertTriangle,
  CalendarClock,
  Cpu,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface TriggerEvent {
  type: string;
  description: string;
  date?: string;
}

interface EnrichmentData {
  companyBrief?: string;
  contactBrief?: string;
  competitiveIntel?: string;
  recommendedAngle?: string;
  painSignals?: string[];
  triggerEvents?: TriggerEvent[];
  techStack?: string[];
}

interface EnrichmentBriefProps {
  data: EnrichmentData;
  className?: string;
}

interface SectionCardProps {
  icon: React.ElementType;
  title: string;
  children: React.ReactNode;
  className?: string;
}

function SectionCard({ icon: Icon, title, children, className }: SectionCardProps) {
  return (
    <Card className={cn("border-gray-200 bg-surface shadow-sm", className)}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <Icon className="h-4 w-4 text-gray-400" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const painSignalColors = [
  "bg-amber-50 text-amber-700 border-amber-200",
  "bg-rose-50 text-rose-700 border-rose-200",
  "bg-orange-50 text-orange-700 border-orange-200",
  "bg-red-50 text-red-700 border-red-200",
  "bg-pink-50 text-pink-700 border-pink-200",
];

export function EnrichmentBrief({ data, className }: EnrichmentBriefProps) {
  return (
    <div className={cn("grid gap-4 md:grid-cols-2", className)}>
      {/* Company Brief */}
      {data.companyBrief && (
        <SectionCard icon={Building2} title="Company Brief">
          <p className="text-sm leading-relaxed text-gray-600">
            {data.companyBrief}
          </p>
        </SectionCard>
      )}

      {/* Contact Brief */}
      {data.contactBrief && (
        <SectionCard icon={User} title="Contact Brief">
          <p className="text-sm leading-relaxed text-gray-600">
            {data.contactBrief}
          </p>
        </SectionCard>
      )}

      {/* Competitive Intel */}
      {data.competitiveIntel && (
        <SectionCard icon={Swords} title="Competitive Intel">
          <p className="text-sm leading-relaxed text-gray-600">
            {data.competitiveIntel}
          </p>
        </SectionCard>
      )}

      {/* Recommended Angle */}
      {data.recommendedAngle && (
        <SectionCard icon={Lightbulb} title="Recommended Angle">
          <p className="text-sm leading-relaxed text-gray-600">
            {data.recommendedAngle}
          </p>
        </SectionCard>
      )}

      {/* Pain Signals */}
      {data.painSignals && data.painSignals.length > 0 && (
        <SectionCard icon={AlertTriangle} title="Pain Signals">
          <div className="flex flex-wrap gap-2">
            {data.painSignals.map((signal, idx) => (
              <span
                key={signal}
                className={cn(
                  "inline-flex rounded-md border px-2.5 py-1 text-xs font-medium",
                  painSignalColors[idx % painSignalColors.length]
                )}
              >
                {signal}
              </span>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Trigger Events */}
      {data.triggerEvents && data.triggerEvents.length > 0 && (
        <SectionCard icon={CalendarClock} title="Trigger Events">
          <ul className="space-y-3">
            {data.triggerEvents.map((event, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                <div>
                  <p className="text-sm font-medium text-gray-700">
                    {event.type}
                  </p>
                  <p className="text-sm text-gray-500">{event.description}</p>
                  {event.date && (
                    <p className="mt-0.5 text-xs text-gray-400">{event.date}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {/* Tech Stack */}
      {data.techStack && data.techStack.length > 0 && (
        <SectionCard icon={Cpu} title="Tech Stack" className="md:col-span-2">
          <div className="flex flex-wrap gap-2">
            {data.techStack.map((tech) => (
              <Badge
                key={tech}
                variant="secondary"
                className="rounded-md bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
              >
                {tech}
              </Badge>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}

export type { EnrichmentData, TriggerEvent };
