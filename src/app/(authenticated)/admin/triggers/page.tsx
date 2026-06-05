import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  Zap,
  Plus,
  CheckCircle2,
  XCircle,
  Clock,
  TrendingUp,
  Calendar,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TRIGGER_EVENT_TYPES } from "@/lib/constants";

export default async function TriggersPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const triggers = await prisma.triggerConfig.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: {
        select: { events: true },
      },
    },
  });

  const parseSafe = (json: string): string[] => {
    try {
      return JSON.parse(json);
    } catch {
      return [];
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Trigger Configuration
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Configure event triggers that detect buying signals for lead
            prioritization.
          </p>
        </div>
        <Button>
          <Plus className="mr-2 h-4 w-4" />
          Add Trigger
        </Button>
      </div>

      {/* Triggers Table */}
      {triggers.length === 0 ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-16">
            <Zap className="h-12 w-12 text-gray-300" />
            <h3 className="mt-4 text-lg font-medium text-gray-900">
              No triggers configured
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              Add triggers to automatically detect buying signals.
            </p>
            <Button variant="outline" className="mt-4">
              <Plus className="mr-2 h-4 w-4" />
              Add Your First Trigger
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-gray-50/50">
                  <TableHead className="pl-6">Type</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Keywords</TableHead>
                  <TableHead>Schedule</TableHead>
                  <TableHead className="text-center">Score Boost</TableHead>
                  <TableHead className="text-center">Events</TableHead>
                  <TableHead className="text-center">Active</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {triggers.map((trigger) => {
                  const typeDef = TRIGGER_EVENT_TYPES.find(
                    (t) => t.value === trigger.type
                  );
                  const keywords = parseSafe(trigger.keywords);

                  return (
                    <TableRow key={trigger.id} className="hover:bg-gray-50">
                      <TableCell className="pl-6">
                        <Badge variant="secondary" className="text-xs">
                          <Zap className="mr-1 h-3 w-3" />
                          {typeDef?.label || trigger.type}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span className="font-medium text-gray-900">
                          {trigger.name}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {keywords.slice(0, 3).map((kw, i) => (
                            <Badge
                              key={i}
                              variant="outline"
                              className="text-[10px]"
                            >
                              {kw}
                            </Badge>
                          ))}
                          {keywords.length > 3 && (
                            <Badge variant="outline" className="text-[10px]">
                              +{keywords.length - 3}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="flex items-center gap-1 text-xs text-gray-500">
                          <Clock className="h-3 w-3" />
                          {trigger.cronSchedule}
                        </span>
                      </TableCell>
                      <TableCell className="text-center">
                        <span className="flex items-center justify-center gap-1 text-sm font-medium text-green-600">
                          <TrendingUp className="h-3 w-3" />+
                          {trigger.scoreBoost}
                        </span>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant="secondary" className="text-xs">
                          {trigger._count.events}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        {trigger.isActive ? (
                          <CheckCircle2 className="mx-auto h-4 w-4 text-green-500" />
                        ) : (
                          <XCircle className="mx-auto h-4 w-4 text-gray-400" />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Summary Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-gray-500">
              Active Triggers
            </p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {triggers.filter((t) => t.isActive).length}
            </p>
          </CardContent>
        </Card>
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-gray-500">
              Total Events Captured
            </p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {triggers.reduce((sum, t) => sum + t._count.events, 0)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-gray-500">
              Trigger Types Used
            </p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {new Set(triggers.map((t) => t.type)).size}
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
