import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  Search,
  Sparkles,
  Zap,
  Send,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Users,
  TrendingUp,
  BarChart3,
} from "lucide-react";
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

export default async function AdminPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const [
    recentJobs,
    monthlyMetrics,
    userStats,
    leadCountByStatus,
    sequenceCountByStatus,
  ] = await Promise.all([
    prisma.backgroundJob.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.dailyMetrics.findMany({
      where: {
        date: {
          gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
        },
      },
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        _count: {
          select: {
            assignedLeads: true,
            sequences: true,
          },
        },
      },
    }),
    prisma.lead.groupBy({
      by: ["status"],
      _count: true,
    }),
    prisma.sequence.groupBy({
      by: ["status"],
      _count: true,
    }),
  ]);

  // Engine statuses based on recent jobs
  const engines = [
    { name: "Discovery Engine", type: "DISCOVERY", icon: Search },
    { name: "Enrichment Engine", type: "ENRICHMENT", icon: Sparkles },
    { name: "Trigger Monitor", type: "TRIGGER", icon: Zap },
    { name: "Instantly Sync", type: "INSTANTLY_SYNC", icon: Send },
    { name: "Close CRM Sync", type: "CLOSE_SYNC", icon: RefreshCw },
  ];

  const engineStatuses = engines.map((engine) => {
    const lastJob = recentJobs.find((j) =>
      j.type.toUpperCase().includes(engine.type)
    );
    return {
      ...engine,
      lastRun: lastJob?.completedAt || lastJob?.startedAt || null,
      status: lastJob?.status || "IDLE",
    };
  });

  const statusIcon = (status: string) => {
    switch (status) {
      case "COMPLETED":
        return <CheckCircle2 className="h-4 w-4 text-green-500" />;
      case "RUNNING":
        return <Clock className="h-4 w-4 text-blue-500 animate-spin" />;
      case "FAILED":
        return <XCircle className="h-4 w-4 text-red-500" />;
      case "QUEUED":
        return <Clock className="h-4 w-4 text-amber-500" />;
      default:
        return <AlertTriangle className="h-4 w-4 text-gray-400" />;
    }
  };

  // Cost tracking
  const totalApolloCredits = monthlyMetrics.reduce(
    (sum, m) => sum + m.apolloCreditsUsed,
    0
  );
  const totalClaudeTokens = monthlyMetrics.reduce(
    (sum, m) => sum + m.claudeTokensUsed,
    0
  );
  const totalSearchQueries = monthlyMetrics.reduce(
    (sum, m) => sum + m.searchQueriesUsed,
    0
  );
  const totalApifyRuns = monthlyMetrics.reduce(
    (sum, m) => sum + m.apifyActorRuns,
    0
  );
  const totalApifyCostCents = monthlyMetrics.reduce(
    (sum, m) => sum + m.apifyCostCents,
    0
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Admin Dashboard</h1>
        <p className="mt-1 text-sm text-gray-500">
          System health, costs, and team performance overview.
        </p>
      </div>

      {/* Engine Health */}
      <div>
        <h2 className="mb-4 text-base font-semibold text-gray-900">
          System Health
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {engineStatuses.map((engine) => {
            const Icon = engine.icon;
            return (
              <Card key={engine.type} className="border-gray-200 shadow-sm">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gray-50">
                      <Icon className="h-5 w-5 text-gray-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-xs font-medium text-gray-900">
                        {engine.name}
                      </p>
                      <div className="mt-1 flex items-center gap-1">
                        {statusIcon(engine.status)}
                        <span className="text-xs text-gray-500">
                          {engine.status === "IDLE" ? "No runs" : engine.status}
                        </span>
                      </div>
                    </div>
                  </div>
                  {engine.lastRun && (
                    <p className="mt-2 text-[10px] text-gray-400">
                      Last run: {new Date(engine.lastRun).toLocaleString()}
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Cost Tracking */}
      <div>
        <h2 className="mb-4 text-base font-semibold text-gray-900">
          Cost Tracking (This Month)
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-gray-500">
                    Apollo Credits
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gray-900">
                    {totalApolloCredits.toLocaleString()}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50">
                  <Search className="h-5 w-5 text-blue-600" />
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-gray-500">
                    Claude Tokens
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gray-900">
                    {totalClaudeTokens.toLocaleString()}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-50">
                  <Sparkles className="h-5 w-5 text-purple-600" />
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-gray-500">
                    Search Queries
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gray-900">
                    {totalSearchQueries.toLocaleString()}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50">
                  <TrendingUp className="h-5 w-5 text-emerald-600" />
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-gray-500">
                    Apify Actors
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gray-900">
                    ${(totalApifyCostCents / 100).toFixed(2)}
                  </p>
                  <p className="mt-1 text-[11px] text-gray-500">
                    {totalApifyRuns.toLocaleString()} runs
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50">
                  <BarChart3 className="h-5 w-5 text-indigo-600" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Team Performance */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4 text-gray-500" />
            Team Performance
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Team Member</TableHead>
                <TableHead className="text-right">Assigned Leads</TableHead>
                <TableHead className="text-right">Sequences</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {userStats.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={3}
                    className="py-8 text-center text-sm text-gray-400"
                  >
                    No active team members.
                  </TableCell>
                </TableRow>
              ) : (
                userStats.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">{user.name}</TableCell>
                    <TableCell className="text-right">
                      {user._count.assignedLeads}
                    </TableCell>
                    <TableCell className="text-right">
                      {user._count.sequences}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Pipeline Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Lead Pipeline</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {leadCountByStatus.map((item) => (
              <div
                key={item.status}
                className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2"
              >
                <span className="text-sm text-gray-700">{item.status}</span>
                <Badge variant="secondary" className="text-xs">
                  {item._count}
                </Badge>
              </div>
            ))}
            {leadCountByStatus.length === 0 && (
              <p className="py-4 text-center text-sm text-gray-400">
                No leads in pipeline.
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Sequence Pipeline</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {sequenceCountByStatus.map((item) => (
              <div
                key={item.status}
                className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2"
              >
                <span className="text-sm text-gray-700">{item.status}</span>
                <Badge variant="secondary" className="text-xs">
                  {item._count}
                </Badge>
              </div>
            ))}
            {sequenceCountByStatus.length === 0 && (
              <p className="py-4 text-center text-sm text-gray-400">
                No sequences in pipeline.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
