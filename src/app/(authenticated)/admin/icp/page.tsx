import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  Target,
  Plus,
  CheckCircle2,
  XCircle,
  Building2,
  Users,
  Briefcase,
  ChevronRight,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default async function IcpListPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const icpDefinitions = await prisma.icpDefinition.findMany({
    orderBy: { createdAt: "desc" },
  });

  const parseSafe = (json: string | null): string[] => {
    if (!json) return [];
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
          <h1 className="text-2xl font-bold text-gray-900">ICP Definitions</h1>
          <p className="mt-1 text-sm text-gray-500">
            Define your Ideal Customer Profiles for lead scoring and targeting.
          </p>
        </div>
        <Link href="/admin/icp/new">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Create ICP
          </Button>
        </Link>
      </div>

      {/* ICP Cards */}
      {icpDefinitions.length === 0 ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-16">
            <Target className="h-12 w-12 text-gray-300" />
            <h3 className="mt-4 text-lg font-medium text-gray-900">
              No ICP definitions yet
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              Create your first ICP to start scoring and qualifying leads.
            </p>
            <Link href="/admin/icp/new" className="mt-4">
              <Button variant="outline">
                <Plus className="mr-2 h-4 w-4" />
                Create ICP Definition
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {icpDefinitions.map((icp) => {
            const titles = parseSafe(icp.targetTitles);
            const industries = parseSafe(icp.targetIndustries);

            return (
              <Link key={icp.id} href={`/admin/icp/${icp.id}`}>
                <Card className="border-gray-200 shadow-sm transition-all hover:border-gray-300 hover:shadow-md cursor-pointer h-full">
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold text-gray-900">
                          {icp.name}
                        </h3>
                        {icp.isActive ? (
                          <Badge className="bg-green-50 text-green-700 border-0 text-xs">
                            <CheckCircle2 className="mr-1 h-3 w-3" />
                            Active
                          </Badge>
                        ) : (
                          <Badge className="bg-gray-50 text-gray-500 border-0 text-xs">
                            <XCircle className="mr-1 h-3 w-3" />
                            Inactive
                          </Badge>
                        )}
                      </div>
                      <ChevronRight className="h-4 w-4 text-gray-400" />
                    </div>

                    <div className="mt-3 space-y-2">
                      {/* Score threshold */}
                      <div className="flex items-center gap-2 text-xs text-gray-500">
                        <Target className="h-3.5 w-3.5 text-gray-400" />
                        Score threshold: {icp.scoreThreshold}
                      </div>

                      {/* Company size */}
                      {(icp.companySizeMin || icp.companySizeMax) && (
                        <div className="flex items-center gap-2 text-xs text-gray-500">
                          <Building2 className="h-3.5 w-3.5 text-gray-400" />
                          Company size: {icp.companySizeMin || "any"} -{" "}
                          {icp.companySizeMax || "any"} employees
                        </div>
                      )}

                      {/* Target titles */}
                      {titles.length > 0 && (
                        <div className="flex items-start gap-2 text-xs text-gray-500">
                          <Briefcase className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
                          <div className="flex flex-wrap gap-1">
                            {titles.slice(0, 4).map((title, i) => (
                              <Badge
                                key={i}
                                variant="secondary"
                                className="text-[10px]"
                              >
                                {title}
                              </Badge>
                            ))}
                            {titles.length > 4 && (
                              <Badge
                                variant="secondary"
                                className="text-[10px]"
                              >
                                +{titles.length - 4} more
                              </Badge>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Industries */}
                      {industries.length > 0 && (
                        <div className="flex items-start gap-2 text-xs text-gray-500">
                          <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
                          <div className="flex flex-wrap gap-1">
                            {industries.slice(0, 3).map((industry, i) => (
                              <Badge
                                key={i}
                                variant="outline"
                                className="text-[10px]"
                              >
                                {industry}
                              </Badge>
                            ))}
                            {industries.length > 3 && (
                              <Badge
                                variant="outline"
                                className="text-[10px]"
                              >
                                +{industries.length - 3} more
                              </Badge>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <p className="mt-3 line-clamp-2 text-xs text-gray-400">
                      {icp.richDescription}
                    </p>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
