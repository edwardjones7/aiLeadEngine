import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getAnalytics, getLiveVisitors, type Range } from "@/lib/analytics";
import { StatCard } from "@/components/shared/stat-card";
import { LocalTime } from "@/components/shared/local-time";
import { AnalyticsChart } from "@/components/website/analytics-chart";
import { LiveNow } from "@/components/website/live-now";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  BarChart3,
  Users,
  Eye,
  MousePointerClick,
  CalendarCheck,
  Send,
  AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const RANGES: { value: Range; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All time" },
];

const TYPE_LABELS: Record<string, { label: string; className: string }> = {
  pageview: { label: "Pageview", className: "bg-purple-100 text-purple-700 border-purple-200" },
  click: { label: "Click", className: "bg-sky-100 text-sky-700 border-sky-200" },
  cta_click: { label: "CTA Click", className: "bg-blue-100 text-blue-700 border-blue-200" },
  calendly_click: { label: "Calendly", className: "bg-green-100 text-green-700 border-green-200" },
  form_submit: { label: "Form Submit", className: "bg-amber-100 text-amber-700 border-amber-200" },
  checkout_click: { label: "Checkout", className: "bg-emerald-100 text-emerald-700 border-emerald-200" },
  course_plug_click: { label: "Course Plug", className: "bg-indigo-100 text-indigo-700 border-indigo-200" },
};

function pct(part: number, whole: number): string {
  if (!whole) return "—";
  return `${Math.round((part / whole) * 100)}%`;
}

export default async function WebAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const sp = await searchParams;
  const range: Range = sp?.range === "30d" || sp?.range === "all" ? sp.range : "7d";

  const [a, live] = await Promise.all([getAnalytics(range), getLiveVisitors()]);
  const { totals, funnel } = a;

  return (
    <div className="space-y-6">
      {/* Header + range toggle */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50">
          <BarChart3 className="h-5 w-5 text-purple-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Web Analytics</h1>
          <p className="text-sm text-gray-500">Traffic and conversions on elenos.ai</p>
        </div>
        <div className="ml-auto flex items-center gap-1 rounded-lg border border-gray-200 bg-surface p-1">
          {RANGES.map((r) => (
            <Link
              key={r.value}
              href={`/web-analytics?range=${r.value}`}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                range === r.value
                  ? "bg-gray-100 text-gray-900"
                  : "text-gray-500 hover:text-gray-900"
              )}
            >
              {r.label}
            </Link>
          ))}
        </div>
      </div>

      {a.error && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="flex items-start gap-3 py-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-sm text-amber-800">
              <p className="font-medium">Couldn&apos;t load analytics</p>
              <p className="mt-0.5 text-amber-700">{a.error}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Live now */}
      <LiveNow initial={live} />

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Sessions" value={totals.sessions.toLocaleString()} icon={Users} />
        <StatCard label="Pageviews" value={totals.pageviews.toLocaleString()} icon={Eye} />
        <StatCard label="CTA Clicks" value={totals.ctaClicks.toLocaleString()} icon={MousePointerClick} />
        <StatCard label="Calendly Clicks" value={totals.calendlyClicks.toLocaleString()} icon={CalendarCheck} />
        <StatCard label="Form Submits" value={totals.formSubmits.toLocaleString()} icon={Send} />
      </div>

      {!a.error && totals.pageviews === 0 && totals.sessions === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-gray-500">
            No analytics events in this range yet. Data appears here once the site sends pageviews.
          </CardContent>
        </Card>
      )}

      {/* Traffic chart */}
      {a.daily.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Traffic over time</CardTitle>
          </CardHeader>
          <CardContent>
            <AnalyticsChart data={a.daily} />
          </CardContent>
        </Card>
      )}

      {/* Conversion funnel */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Conversion funnel</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {[
            { label: "Pageviews", value: funnel.pageviews, color: "bg-purple-500" },
            { label: "CTA Clicks", value: funnel.ctaClicks, color: "bg-blue-500" },
            { label: "Calendly Clicks", value: funnel.calendlyClicks, color: "bg-green-500" },
            { label: "Form Submits", value: funnel.formSubmits, color: "bg-amber-500" },
          ].map((step) => (
            <div key={step.label} className="space-y-1">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-gray-700">{step.label}</span>
                <span className="text-gray-500">
                  {step.value.toLocaleString()}{" "}
                  <span className="text-gray-400">({pct(step.value, funnel.pageviews)} of views)</span>
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                <div
                  className={cn("h-full rounded-full", step.color)}
                  style={{ width: pct(step.value, Math.max(funnel.pageviews, 1)) }}
                />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Top tables */}
      <div className="grid gap-4 lg:grid-cols-2">
        <TopTable title="Top Pages" rows={a.topPages.map((p) => ({ key: p.path, count: p.count }))} colName="Path" />
        <TopTable title="Top Clicked Elements" rows={a.topClicks.map((c) => ({ key: c.name, count: c.count }))} colName="Element" />
        <TopTable title="Top Referrers" rows={a.topReferrers.map((r) => ({ key: r.referrer, count: r.count }))} colName="Source" />
        <TopTable title="Top Countries" rows={a.topCountries.map((c) => ({ key: c.country, count: c.count }))} colName="Country" />
      </div>

      {/* Recent events */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent events</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Path</TableHead>
                <TableHead>Country</TableHead>
                <TableHead className="text-right">When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {a.recent.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-sm text-gray-500">
                    No events yet.
                  </TableCell>
                </TableRow>
              ) : (
                a.recent.map((e) => {
                  const t = TYPE_LABELS[e.type] ?? { label: e.type, className: "bg-gray-100 text-gray-600 border-gray-200" };
                  return (
                    <TableRow key={e.id}>
                      <TableCell>
                        <Badge variant="outline" className={cn("text-[10px]", t.className)}>
                          {t.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-medium text-gray-900">{e.path}</TableCell>
                      <TableCell className="text-gray-500">{e.country ?? "—"}</TableCell>
                      <TableCell className="text-right text-gray-500">
                        <LocalTime iso={e.occurred_at} />
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function TopTable({
  title,
  rows,
  colName,
}: {
  title: string;
  rows: { key: string; count: number }[];
  colName: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{colName}</TableHead>
              <TableHead className="text-right">Count</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={2} className="py-6 text-center text-sm text-gray-400">
                  No data
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.key}>
                  <TableCell className="max-w-[200px] truncate text-gray-700">{r.key}</TableCell>
                  <TableCell className="text-right font-medium text-gray-900">{r.count}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
