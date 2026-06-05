import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  Activity,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  RefreshCw,
  Ban,
  PlayCircle,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface JobsPageProps {
  searchParams: Promise<{
    status?: string;
  }>;
}

export default async function JobsPage({ searchParams }: JobsPageProps) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const params = await searchParams;
  const statusFilter = params.status;

  const where: Record<string, unknown> = {};
  if (statusFilter) where.status = statusFilter;

  const [jobs, statusCounts] = await Promise.all([
    prisma.backgroundJob.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.backgroundJob.groupBy({
      by: ["status"],
      _count: true,
    }),
  ]);

  const statusConfig: Record<
    string,
    { label: string; icon: React.ReactNode; color: string; badgeColor: string }
  > = {
    QUEUED: {
      label: "Queued",
      icon: <Clock className="h-4 w-4 text-amber-500" />,
      color: "text-amber-700",
      badgeColor: "bg-amber-50 text-amber-700",
    },
    RUNNING: {
      label: "Running",
      icon: <Loader2 className="h-4 w-4 animate-spin text-blue-500" />,
      color: "text-blue-700",
      badgeColor: "bg-blue-50 text-blue-700",
    },
    COMPLETED: {
      label: "Completed",
      icon: <CheckCircle2 className="h-4 w-4 text-green-500" />,
      color: "text-green-700",
      badgeColor: "bg-green-50 text-green-700",
    },
    FAILED: {
      label: "Failed",
      icon: <XCircle className="h-4 w-4 text-red-500" />,
      color: "text-red-700",
      badgeColor: "bg-red-50 text-red-700",
    },
    CANCELLED: {
      label: "Cancelled",
      icon: <Ban className="h-4 w-4 text-gray-500" />,
      color: "text-gray-700",
      badgeColor: "bg-gray-50 text-gray-700",
    },
  };

  const statusFilters = [
    { value: "", label: "All" },
    { value: "QUEUED", label: "Queued" },
    { value: "RUNNING", label: "Running" },
    { value: "COMPLETED", label: "Completed" },
    { value: "FAILED", label: "Failed" },
    { value: "CANCELLED", label: "Cancelled" },
  ];

  const getCount = (status: string) => {
    const found = statusCounts.find((s) => s.status === status);
    return found?._count || 0;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">
          Background Job Monitor
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          View and manage background processing jobs.
        </p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        {["QUEUED", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"].map(
          (status) => {
            const config = statusConfig[status];
            return (
              <Card key={status} className="border-gray-200 shadow-sm">
                <CardContent className="p-4">
                  <div className="flex items-center gap-2">
                    {config.icon}
                    <span className="text-xs font-medium text-gray-500">
                      {config.label}
                    </span>
                  </div>
                  <p className="mt-1 text-2xl font-bold text-gray-900">
                    {getCount(status)}
                  </p>
                </CardContent>
              </Card>
            );
          }
        )}
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        {statusFilters.map((f) => (
          <a
            key={f.value}
            href={`/admin/jobs${f.value ? `?status=${f.value}` : ""}`}
          >
            <Badge
              variant={
                (statusFilter || "") === f.value ? "default" : "outline"
              }
              className="cursor-pointer px-3 py-1 text-xs"
            >
              {f.label}
            </Badge>
          </a>
        ))}
      </div>

      {/* Jobs Table */}
      <Card className="border-gray-200 shadow-sm">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-gray-50/50">
                <TableHead className="pl-6">Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead>Started</TableHead>
                <TableHead>Completed</TableHead>
                <TableHead>Error</TableHead>
                <TableHead className="text-right pr-6">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="py-12 text-center text-sm text-gray-400"
                  >
                    <Activity className="mx-auto h-8 w-8 text-gray-300" />
                    <p className="mt-2">No jobs found.</p>
                  </TableCell>
                </TableRow>
              ) : (
                jobs.map((job) => {
                  const config =
                    statusConfig[job.status] || statusConfig.QUEUED;
                  return (
                    <TableRow key={job.id} className="hover:bg-gray-50">
                      <TableCell className="pl-6">
                        <Badge variant="secondary" className="text-xs font-mono">
                          {job.type}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          className={`border-0 text-xs ${config.badgeColor}`}
                        >
                          {config.icon}
                          <span className="ml-1">{config.label}</span>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-gray-600">
                        {job.attempts}/{job.maxAttempts}
                      </TableCell>
                      <TableCell className="text-xs text-gray-500">
                        {job.startedAt
                          ? new Date(job.startedAt).toLocaleString()
                          : "---"}
                      </TableCell>
                      <TableCell className="text-xs text-gray-500">
                        {job.completedAt
                          ? new Date(job.completedAt).toLocaleString()
                          : "---"}
                      </TableCell>
                      <TableCell>
                        {job.error ? (
                          <span
                            className="inline-flex max-w-[200px] items-center gap-1 truncate text-xs text-red-600"
                            title={job.error}
                          >
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {job.error}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">---</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        <div className="flex items-center justify-end gap-1">
                          {(job.status === "FAILED" ||
                            job.status === "QUEUED") && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                            >
                              <RefreshCw className="mr-1 h-3 w-3" />
                              Retry
                            </Button>
                          )}
                          {(job.status === "QUEUED" ||
                            job.status === "RUNNING") && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs text-red-600 hover:text-red-700"
                            >
                              <Ban className="mr-1 h-3 w-3" />
                              Cancel
                            </Button>
                          )}
                        </div>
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
