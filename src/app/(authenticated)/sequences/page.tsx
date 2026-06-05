import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  Mail,
  CheckCircle,
  Send,
  Pause,
  Clock,
  XCircle,
  Sparkles,
  ChevronRight,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SEQUENCE_STATUSES } from "@/lib/constants";

export default async function SequencesPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const sequences = await prisma.sequence.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      lead: true,
      steps: true,
      user: true,
    },
  });

  const grouped = SEQUENCE_STATUSES.reduce(
    (acc, status) => {
      acc[status.value] = sequences.filter((s) => s.status === status.value);
      return acc;
    },
    {} as Record<string, typeof sequences>
  );

  const draftCount = grouped["DRAFT"]?.length || 0;
  const approvedCount = grouped["APPROVED"]?.length || 0;

  const statusIcons: Record<string, React.ReactNode> = {
    DRAFT: <Clock className="h-4 w-4 text-slate-500" />,
    APPROVED: <CheckCircle className="h-4 w-4 text-green-500" />,
    DEPLOYED: <Send className="h-4 w-4 text-violet-500" />,
    PAUSED: <Pause className="h-4 w-4 text-yellow-500" />,
    COMPLETED: <CheckCircle className="h-4 w-4 text-emerald-500" />,
    CANCELLED: <XCircle className="h-4 w-4 text-red-400" />,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Sequences</h1>
          <p className="mt-1 text-sm text-gray-500">
            {sequences.length} total sequence{sequences.length !== 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex gap-2">
          {draftCount > 0 && (
            <Button variant="outline" size="sm">
              <CheckCircle className="mr-2 h-4 w-4" />
              Approve All Drafts ({draftCount})
            </Button>
          )}
          {approvedCount > 0 && (
            <Button size="sm">
              <Send className="mr-2 h-4 w-4" />
              Deploy Approved ({approvedCount})
            </Button>
          )}
        </div>
      </div>

      {sequences.length === 0 ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-16">
            <Mail className="h-12 w-12 text-gray-300" />
            <h3 className="mt-4 text-lg font-medium text-gray-900">
              No sequences yet
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              Generate sequences from enriched leads to start outreach.
            </p>
            <Link href="/leads" className="mt-4">
              <Button variant="outline">
                <Sparkles className="mr-2 h-4 w-4" />
                Go to Leads
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-8">
          {SEQUENCE_STATUSES.map((statusDef) => {
            const items = grouped[statusDef.value];
            if (!items || items.length === 0) return null;

            return (
              <div key={statusDef.value}>
                <div className="mb-3 flex items-center gap-2">
                  {statusIcons[statusDef.value]}
                  <h2 className="text-base font-semibold text-gray-900">
                    {statusDef.label}
                  </h2>
                  <Badge variant="secondary" className="text-xs">
                    {items.length}
                  </Badge>
                </div>

                <div className="space-y-3">
                  {items.map((seq) => (
                    <Link key={seq.id} href={`/sequences/${seq.id}`}>
                      <Card className="border-gray-200 shadow-sm transition-all hover:border-gray-300 hover:shadow-md cursor-pointer mb-3">
                        <CardContent className="p-5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-4">
                              <div>
                                <div className="flex items-center gap-2">
                                  <h3 className="text-sm font-semibold text-gray-900">
                                    {seq.lead.firstName} {seq.lead.lastName}
                                  </h3>
                                  <span className="text-xs text-gray-400">
                                    at {seq.lead.companyName}
                                  </span>
                                </div>
                                <div className="mt-1 flex items-center gap-3 text-xs text-gray-500">
                                  {seq.messagingFramework && (
                                    <span className="flex items-center gap-1">
                                      <Sparkles className="h-3 w-3" />
                                      {seq.messagingFramework}
                                    </span>
                                  )}
                                  <span>
                                    {seq.steps.length} step
                                    {seq.steps.length !== 1 ? "s" : ""}
                                  </span>
                                  <span>
                                    Created{" "}
                                    {new Date(seq.createdAt).toLocaleDateString()}
                                  </span>
                                  {seq.deployedAt && (
                                    <span>
                                      Deployed{" "}
                                      {new Date(seq.deployedAt).toLocaleDateString()}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <Badge variant="secondary" className="text-xs">
                                <span
                                  className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${statusDef.color}`}
                                />
                                {statusDef.label}
                              </Badge>
                              <ChevronRight className="h-4 w-4 text-gray-400" />
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
