import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  BarChart3,
  TrendingUp,
  Users,
  Mail,
  MessageSquare,
  Calendar,
  DollarSign,
  Activity,
  PieChart,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function AnalyticsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  // Fetch metrics
  const [totalLeads, totalSequences, totalMeetings, recentMetrics] =
    await Promise.all([
      prisma.lead.count(),
      prisma.sequence.count(),
      prisma.lead.count({ where: { status: "MEETING_BOOKED" } }),
      prisma.dailyMetrics.findMany({
        orderBy: { date: "desc" },
        take: 30,
      }),
    ]);

  const totalEmails = recentMetrics.reduce(
    (sum, m) => sum + m.emailsSent,
    0
  );
  const totalReplies = recentMetrics.reduce(
    (sum, m) => sum + m.emailsReplied,
    0
  );
  const totalOpens = recentMetrics.reduce(
    (sum, m) => sum + m.emailsOpened,
    0
  );
  const overallReplyRate =
    totalEmails > 0 ? ((totalReplies / totalEmails) * 100).toFixed(1) : "0";
  const overallOpenRate =
    totalEmails > 0 ? ((totalOpens / totalEmails) * 100).toFixed(1) : "0";

  const summaryCards = [
    {
      title: "Total Leads",
      value: totalLeads,
      icon: Users,
      color: "text-blue-600",
      bg: "bg-blue-50",
    },
    {
      title: "Total Sequences",
      value: totalSequences,
      icon: Mail,
      color: "text-purple-600",
      bg: "bg-purple-50",
    },
    {
      title: "Emails Sent (30d)",
      value: totalEmails,
      icon: MessageSquare,
      color: "text-indigo-600",
      bg: "bg-indigo-50",
    },
    {
      title: "Meetings Booked",
      value: totalMeetings,
      icon: Calendar,
      color: "text-emerald-600",
      bg: "bg-emerald-50",
    },
    {
      title: "Reply Rate",
      value: `${overallReplyRate}%`,
      icon: TrendingUp,
      color: "text-amber-600",
      bg: "bg-amber-50",
    },
    {
      title: "Open Rate",
      value: `${overallOpenRate}%`,
      icon: BarChart3,
      color: "text-cyan-600",
      bg: "bg-cyan-50",
    },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Analytics</h1>
        <p className="mt-1 text-sm text-gray-500">
          Performance metrics and insights across your outbound engine.
        </p>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.title} className="border-gray-200 shadow-sm">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-lg ${card.bg}`}
                  >
                    <Icon className={`h-5 w-5 ${card.color}`} />
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">{card.title}</p>
                    <p className="text-lg font-bold text-gray-900">
                      {typeof card.value === "number"
                        ? card.value.toLocaleString()
                        : card.value}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Charts (Placeholders) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Leads Over Time */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <TrendingUp className="h-4 w-4 text-gray-500" />
              Leads Over Time
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/50">
              <div className="text-center">
                <BarChart3 className="mx-auto h-10 w-10 text-gray-300" />
                <p className="mt-2 text-sm text-gray-400">
                  Leads discovered, qualified, and enriched over time
                </p>
                <Badge variant="secondary" className="mt-2 text-xs">
                  Chart coming soon
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Reply Rates by Framework */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <MessageSquare className="h-4 w-4 text-gray-500" />
              Reply Rates by Framework
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/50">
              <div className="text-center">
                <PieChart className="mx-auto h-10 w-10 text-gray-300" />
                <p className="mt-2 text-sm text-gray-400">
                  Compare reply rates across messaging frameworks
                </p>
                <Badge variant="secondary" className="mt-2 text-xs">
                  Chart coming soon
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Performance by Industry */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4 text-gray-500" />
              Performance by Industry
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/50">
              <div className="text-center">
                <BarChart3 className="mx-auto h-10 w-10 text-gray-300" />
                <p className="mt-2 text-sm text-gray-400">
                  Reply rates and conversion by target industry
                </p>
                <Badge variant="secondary" className="mt-2 text-xs">
                  Chart coming soon
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Cost Tracking */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <DollarSign className="h-4 w-4 text-gray-500" />
              Cost Tracking
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/50">
              <div className="text-center">
                <DollarSign className="mx-auto h-10 w-10 text-gray-300" />
                <p className="mt-2 text-sm text-gray-400">
                  API credits and token usage over time
                </p>
                <Badge variant="secondary" className="mt-2 text-xs">
                  Chart coming soon
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Daily Metrics Table */}
      {recentMetrics.length > 0 && (
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Daily Metrics (Last 30 Days)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/50">
                    <th className="px-3 py-2 text-left font-medium text-gray-500">
                      Date
                    </th>
                    <th className="px-3 py-2 text-right font-medium text-gray-500">
                      Discovered
                    </th>
                    <th className="px-3 py-2 text-right font-medium text-gray-500">
                      Qualified
                    </th>
                    <th className="px-3 py-2 text-right font-medium text-gray-500">
                      Enriched
                    </th>
                    <th className="px-3 py-2 text-right font-medium text-gray-500">
                      Sent
                    </th>
                    <th className="px-3 py-2 text-right font-medium text-gray-500">
                      Opened
                    </th>
                    <th className="px-3 py-2 text-right font-medium text-gray-500">
                      Replied
                    </th>
                    <th className="px-3 py-2 text-right font-medium text-gray-500">
                      Meetings
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recentMetrics.slice(0, 14).map((metric) => (
                    <tr
                      key={metric.id}
                      className="border-b border-gray-50"
                    >
                      <td className="px-3 py-2 text-gray-600">
                        {new Date(metric.date).toLocaleDateString()}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-600">
                        {metric.leadsDiscovered}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-600">
                        {metric.leadsQualified}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-600">
                        {metric.leadsEnriched}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-600">
                        {metric.emailsSent}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-600">
                        {metric.emailsOpened}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-600">
                        {metric.emailsReplied}
                      </td>
                      <td className="px-3 py-2 text-right text-gray-600">
                        {metric.meetingsBooked}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
