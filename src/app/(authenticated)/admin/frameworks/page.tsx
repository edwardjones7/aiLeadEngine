import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  FileText,
  Plus,
  CheckCircle2,
  XCircle,
  MessageSquare,
  TrendingUp,
  BarChart3,
  Sparkles,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FRAMEWORK_CATEGORIES } from "@/lib/constants";

export default async function FrameworksPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const frameworks = await prisma.messagingFramework.findMany({
    orderBy: [{ isActive: "desc" }, { timesUsed: "desc" }],
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Messaging Frameworks
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Configure outreach templates and messaging strategies for AI-powered
            sequence generation.
          </p>
        </div>
        <Button>
          <Plus className="mr-2 h-4 w-4" />
          Create Framework
        </Button>
      </div>

      {/* Frameworks */}
      {frameworks.length === 0 ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-16">
            <FileText className="h-12 w-12 text-gray-300" />
            <h3 className="mt-4 text-lg font-medium text-gray-900">
              No messaging frameworks yet
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              Create frameworks to guide AI in generating outreach sequences.
            </p>
            <Button variant="outline" className="mt-4">
              <Plus className="mr-2 h-4 w-4" />
              Create Your First Framework
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {frameworks.map((framework) => {
            const categoryDef = FRAMEWORK_CATEGORIES.find(
              (c) => c.value === framework.category
            );

            return (
              <Card
                key={framework.id}
                className="border-gray-200 shadow-sm transition-all hover:border-gray-300 hover:shadow-md cursor-pointer"
              >
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-semibold text-gray-900">
                          {framework.name}
                        </h3>
                        {framework.isActive ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 text-gray-400" />
                        )}
                      </div>
                      <Badge
                        variant="secondary"
                        className="mt-1.5 text-[10px]"
                      >
                        {categoryDef?.label || framework.category}
                      </Badge>
                    </div>
                  </div>

                  {framework.description && (
                    <p className="mt-3 line-clamp-2 text-xs text-gray-500">
                      {framework.description}
                    </p>
                  )}

                  <div className="mt-4 grid grid-cols-3 gap-3 border-t border-gray-100 pt-3">
                    <div className="text-center">
                      <p className="text-xs text-gray-400">Used</p>
                      <p className="mt-0.5 flex items-center justify-center gap-1 text-sm font-semibold text-gray-900">
                        <MessageSquare className="h-3 w-3 text-gray-400" />
                        {framework.timesUsed}
                      </p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-400">Reply Rate</p>
                      <p className="mt-0.5 flex items-center justify-center gap-1 text-sm font-semibold text-gray-900">
                        <TrendingUp className="h-3 w-3 text-gray-400" />
                        {framework.avgReplyRate != null
                          ? `${(framework.avgReplyRate * 100).toFixed(1)}%`
                          : "---"}
                      </p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-400">Open Rate</p>
                      <p className="mt-0.5 flex items-center justify-center gap-1 text-sm font-semibold text-gray-900">
                        <BarChart3 className="h-3 w-3 text-gray-400" />
                        {framework.avgOpenRate != null
                          ? `${(framework.avgOpenRate * 100).toFixed(1)}%`
                          : "---"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs text-gray-400">
                    <span>
                      Created {new Date(framework.createdAt).toLocaleDateString()}
                    </span>
                    <Button variant="ghost" size="sm" className="h-7 text-xs">
                      Edit
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-gray-500">
              Total Frameworks
            </p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {frameworks.length}
            </p>
          </CardContent>
        </Card>
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-gray-500">Active</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {frameworks.filter((f) => f.isActive).length}
            </p>
          </CardContent>
        </Card>
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-gray-500">Total Uses</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {frameworks.reduce((sum, f) => sum + f.timesUsed, 0)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-gray-500">
              Best Reply Rate
            </p>
            <p className="mt-1 text-2xl font-bold text-gray-900">
              {(() => {
                const rates = frameworks
                  .filter((f) => f.avgReplyRate != null)
                  .map((f) => f.avgReplyRate!);
                if (rates.length === 0) return "---";
                return `${(Math.max(...rates) * 100).toFixed(1)}%`;
              })()}
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
