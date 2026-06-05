import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  Users,
  FileText,
  MessageSquare,
  Calendar,
  AlertCircle,
  Clock,
  Zap,
  TrendingUp,
  Activity,
  DollarSign,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActiveJobs } from "@/components/dashboard/active-jobs";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const userId = session.user.id;
  const isAdmin = session.user.role === "ADMIN";

  // Fetch stats
  const [
    leadsWaiting,
    sequencesToReview,
    meetingsBooked,
    recentActivities,
  ] = await Promise.all([
    prisma.lead.count({
      where: { status: "ENRICHED", assignedToId: userId },
    }),
    prisma.sequence.count({
      where: { status: "DRAFT" },
    }),
    prisma.lead.count({
      where: { status: "MEETING_BOOKED" },
    }),
    prisma.activity.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { lead: true },
    }),
  ]);

  // Admin-only data
  let jobStats = { queued: 0, running: 0, failed: 0 };
  let costData = {
    apolloCredits: 0,
    claudeTokens: 0,
    claudeInputTokens: 0,
    claudeOutputTokens: 0,
    serperQueries: 0,
    apifyActorRuns: 0,
    apifyComputeUnits: 0,
    apifyCostCents: 0,
    estimatedCostCents: 0,
    leadsDiscovered: 0,
  };

  if (isAdmin) {
    // Use UTC month start to match how trackUsage stores dates (UTC midnight)
    const now = new Date();
    const monthStartUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [queuedJobs, runningJobs, failedJobs, metrics] = await Promise.all([
      prisma.backgroundJob.count({ where: { status: "QUEUED" } }),
      prisma.backgroundJob.count({ where: { status: "RUNNING" } }),
      prisma.backgroundJob.count({ where: { status: "FAILED" } }),
      prisma.dailyMetrics.findMany({
        where: {
          date: { gte: monthStartUtc },
        },
      }),
    ]);

    jobStats = { queued: queuedJobs, running: runningJobs, failed: failedJobs };
    costData = {
      apolloCredits: metrics.reduce((sum, m) => sum + m.apolloCreditsUsed, 0),
      claudeTokens: metrics.reduce((sum, m) => sum + m.claudeTokensUsed, 0),
      claudeInputTokens: metrics.reduce((sum, m) => sum + m.claudeInputTokens, 0),
      claudeOutputTokens: metrics.reduce((sum, m) => sum + m.claudeOutputTokens, 0),
      serperQueries: metrics.reduce((sum, m) => sum + m.searchQueriesUsed, 0),
      apifyActorRuns: metrics.reduce((sum, m) => sum + m.apifyActorRuns, 0),
      apifyComputeUnits: metrics.reduce((sum, m) => sum + m.apifyComputeUnits, 0),
      apifyCostCents: metrics.reduce((sum, m) => sum + m.apifyCostCents, 0),
      estimatedCostCents: metrics.reduce((sum, m) => sum + m.estimatedCostCents, 0),
      leadsDiscovered: metrics.reduce((sum, m) => sum + m.leadsDiscovered, 0),
    };
  }

  const repliesPending = 0; // Placeholder

  const statCards = [
    {
      title: "Leads Waiting",
      value: leadsWaiting,
      icon: Users,
      description: "Enriched & assigned to you",
      color: "text-blue-600",
      bg: "bg-blue-50",
    },
    {
      title: "Sequences to Review",
      value: sequencesToReview,
      icon: FileText,
      description: "Draft sequences pending review",
      color: "text-purple-600",
      bg: "bg-purple-50",
    },
    {
      title: "Replies Pending",
      value: repliesPending,
      icon: MessageSquare,
      description: "Awaiting your response",
      color: "text-amber-600",
      bg: "bg-amber-50",
    },
    {
      title: "Meetings Booked",
      value: meetingsBooked,
      icon: Calendar,
      description: "Total meetings booked",
      color: "text-emerald-600",
      bg: "bg-emerald-50",
    },
  ];

  const actionItems = [
    {
      priority: "high" as const,
      text: `${leadsWaiting} enriched leads ready for sequence generation`,
      visible: leadsWaiting > 0,
    },
    {
      priority: "high" as const,
      text: `${sequencesToReview} sequences awaiting review and approval`,
      visible: sequencesToReview > 0,
    },
    {
      priority: "medium" as const,
      text: `${repliesPending} replies need attention`,
      visible: repliesPending > 0,
    },
    {
      priority: "low" as const,
      text: "All caught up! Consider importing new leads.",
      visible: leadsWaiting === 0 && sequencesToReview === 0 && repliesPending === 0,
    },
  ].filter((item) => item.visible);

  const priorityColors = {
    high: "border-l-red-500 bg-red-50/50",
    medium: "border-l-amber-500 bg-amber-50/50",
    low: "border-l-green-500 bg-green-50/50",
  };

  return (
    <div className="space-y-8">
      {/* Welcome */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">
          Welcome back, {session.user.name?.split(" ")[0]}
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          Here&apos;s what&apos;s happening with your outbound engine today.
        </p>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.title} className="border-gray-200 shadow-sm">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-500">
                      {card.title}
                    </p>
                    <p className="mt-2 text-3xl font-bold text-gray-900">
                      {card.value}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      {card.description}
                    </p>
                  </div>
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-lg ${card.bg}`}
                  >
                    <Icon className={`h-6 w-6 ${card.color}`} />
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Active Jobs — real-time progress */}
      <ActiveJobs />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Action Items */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertCircle className="h-4 w-4 text-gray-500" />
              Action Items
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {actionItems.map((item, i) => (
              <div
                key={i}
                className={`rounded-lg border-l-4 px-4 py-3 ${priorityColors[item.priority]}`}
              >
                <p className="text-sm text-gray-700">{item.text}</p>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* This Week's Activity */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <TrendingUp className="h-4 w-4 text-gray-500" />
              This Week&apos;s Activity
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/50">
              <div className="text-center">
                <Activity className="mx-auto h-8 w-8 text-gray-300" />
                <p className="mt-2 text-sm text-gray-400">
                  Activity chart coming soon
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Activity */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4 text-gray-500" />
            Recent Activity
          </CardTitle>
        </CardHeader>
        <CardContent>
          {recentActivities.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">
              No recent activity yet.
            </p>
          ) : (
            <div className="space-y-3">
              {recentActivities.map((activity) => (
                <div
                  key={activity.id}
                  className="flex items-start gap-3 rounded-lg p-2 hover:bg-gray-50"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100">
                    <Zap className="h-4 w-4 text-gray-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900">
                      {activity.title}
                    </p>
                    {activity.description && (
                      <p className="mt-0.5 truncate text-xs text-gray-500">
                        {activity.description}
                      </p>
                    )}
                  </div>
                  <time className="shrink-0 text-xs text-gray-400">
                    {new Date(activity.createdAt).toLocaleDateString()}
                  </time>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Admin Section */}
      {isAdmin && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* System Health */}
          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4 text-gray-500" />
                System Health
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between rounded-lg bg-gray-50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-green-500" />
                  <span className="text-sm text-gray-700">Queued Jobs</span>
                </div>
                <Badge variant="secondary">{jobStats.queued}</Badge>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-gray-50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-blue-500" />
                  <span className="text-sm text-gray-700">Running Jobs</span>
                </div>
                <Badge variant="secondary">{jobStats.running}</Badge>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-gray-50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <XCircle className="h-4 w-4 text-red-500" />
                  <span className="text-sm text-gray-700">Failed Jobs</span>
                </div>
                <Badge
                  variant={jobStats.failed > 0 ? "destructive" : "secondary"}
                >
                  {jobStats.failed}
                </Badge>
              </div>
            </CardContent>
          </Card>

          {/* Cost This Month */}
          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <DollarSign className="h-4 w-4 text-gray-500" />
                Cost This Month
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Estimated Total Cost */}
              <div className="rounded-lg bg-emerald-50 px-4 py-3">
                <p className="text-xs font-medium text-emerald-600">
                  Estimated Total Cost
                </p>
                <p className="mt-1 text-2xl font-bold text-gray-900">
                  ${(costData.estimatedCostCents / 100).toFixed(2)}
                </p>
                {costData.leadsDiscovered > 0 && (
                  <p className="mt-1 text-xs text-gray-500">
                    ${(costData.estimatedCostCents / costData.leadsDiscovered / 100).toFixed(2)} per lead discovered
                  </p>
                )}
              </div>

              {/* Cost Breakdown */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Breakdown
                </p>
                <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                  <span className="text-xs text-gray-600">Claude AI</span>
                  <span className="text-xs font-medium text-gray-900">
                    {costData.claudeTokens.toLocaleString()} tokens
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                  <span className="text-xs text-gray-600">Apollo</span>
                  <span className="text-xs font-medium text-gray-900">
                    {costData.apolloCredits.toLocaleString()} credits
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                  <span className="text-xs text-gray-600">Serper</span>
                  <span className="text-xs font-medium text-gray-900">
                    {costData.serperQueries.toLocaleString()} queries
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                  <span className="text-xs text-gray-600">Apify Actors</span>
                  <span className="text-xs font-medium text-gray-900">
                    ${(costData.apifyCostCents / 100).toFixed(2)} ({costData.apifyActorRuns.toLocaleString()} runs,{" "}
                    {costData.apifyComputeUnits.toFixed(2)} CUs)
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
