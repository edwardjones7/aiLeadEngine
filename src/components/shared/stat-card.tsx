import { ArrowUp, ArrowDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";

interface StatCardProps {
  label: string;
  value: string | number;
  trend?: {
    value: number;
    direction: "up" | "down";
  };
  subtitle?: string;
  icon?: LucideIcon;
}

export function StatCard({ label, value, trend, subtitle, icon: Icon }: StatCardProps) {
  return (
    <Card className="border-gray-200 bg-surface shadow-sm">
      <CardContent className="p-6">
        <div className="flex items-start justify-between">
          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-500">{label}</p>
            <div className="flex items-baseline gap-2">
              <p className="text-3xl font-bold tracking-tight text-gray-900">
                {value}
              </p>
              {trend && (
                <span
                  className={cn(
                    "inline-flex items-center gap-0.5 text-sm font-medium",
                    trend.direction === "up"
                      ? "text-green-600"
                      : "text-red-600"
                  )}
                >
                  {trend.direction === "up" ? (
                    <ArrowUp className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDown className="h-3.5 w-3.5" />
                  )}
                  {trend.value}%
                </span>
              )}
            </div>
            {subtitle && (
              <p className="text-sm text-gray-400">{subtitle}</p>
            )}
          </div>
          {Icon && (
            <div className="rounded-lg bg-gray-50 p-2.5">
              <Icon className="h-5 w-5 text-gray-400" />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
