import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect, notFound } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Mail,
  CheckCircle,
  Send,
  Pause,
  Play,
  Clock,
  Linkedin,
  Phone,
  Target,
  Sparkles,
  Eye,
  Reply,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SEQUENCE_STATUSES } from "@/lib/constants";

interface SequenceDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function SequenceDetailPage({
  params,
}: SequenceDetailPageProps) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { id } = await params;

  const sequence = await prisma.sequence.findUnique({
    where: { id },
    include: {
      lead: true,
      user: true,
      steps: {
        orderBy: { stepNumber: "asc" },
      },
    },
  });

  if (!sequence) notFound();

  const statusDef = SEQUENCE_STATUSES.find((s) => s.value === sequence.status);

  const channelIcons: Record<string, React.ReactNode> = {
    email: <Mail className="h-4 w-4" />,
    linkedin: <Linkedin className="h-4 w-4" />,
    phone: <Phone className="h-4 w-4" />,
  };

  const getStepStatus = (step: (typeof sequence.steps)[0]) => {
    if (step.bouncedAt) return { label: "Bounced", color: "text-red-500", icon: <AlertTriangle className="h-3.5 w-3.5" /> };
    if (step.repliedAt) return { label: "Replied", color: "text-green-600", icon: <Reply className="h-3.5 w-3.5" /> };
    if (step.openedAt) return { label: "Opened", color: "text-blue-500", icon: <Eye className="h-3.5 w-3.5" /> };
    if (step.sentAt) return { label: "Sent", color: "text-violet-500", icon: <Send className="h-3.5 w-3.5" /> };
    return { label: "Pending", color: "text-gray-400", icon: <Clock className="h-3.5 w-3.5" /> };
  };

  return (
    <div className="space-y-6">
      {/* Back nav */}
      <Link
        href="/sequences"
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Sequences
      </Link>

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">
              Sequence for {sequence.lead.firstName} {sequence.lead.lastName}
            </h1>
            <Badge variant="secondary">
              <span
                className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${statusDef?.color || "bg-gray-400"}`}
              />
              {statusDef?.label || sequence.status}
            </Badge>
          </div>
          <div className="mt-2 flex items-center gap-4 text-sm text-gray-500">
            <span className="flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5" />
              {sequence.lead.companyName}
            </span>
            {sequence.messagingFramework && (
              <span className="flex items-center gap-1">
                <Sparkles className="h-3.5 w-3.5" />
                {sequence.messagingFramework}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Target className="h-3.5 w-3.5" />
              {sequence.steps.length} steps
            </span>
            <span>
              Created {new Date(sequence.createdAt).toLocaleDateString()}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {sequence.status === "DRAFT" && (
            <Button variant="outline" size="sm">
              <CheckCircle className="mr-2 h-3.5 w-3.5" />
              Approve
            </Button>
          )}
          {sequence.status === "APPROVED" && (
            <Button size="sm">
              <Send className="mr-2 h-3.5 w-3.5" />
              Deploy
            </Button>
          )}
          {sequence.status === "DEPLOYED" && (
            <Button variant="outline" size="sm">
              <Pause className="mr-2 h-3.5 w-3.5" />
              Pause
            </Button>
          )}
          {sequence.status === "PAUSED" && (
            <Button size="sm">
              <Play className="mr-2 h-3.5 w-3.5" />
              Resume
            </Button>
          )}
        </div>
      </div>

      {/* Lead Info */}
      <Card className="border-gray-200 shadow-sm">
        <CardContent className="flex items-center gap-6 p-4">
          <Link
            href={`/leads/${sequence.lead.id}`}
            className="text-sm font-medium text-blue-600 hover:underline"
          >
            View Lead Profile
          </Link>
          {sequence.lead.email && (
            <span className="flex items-center gap-1.5 text-sm text-gray-500">
              <Mail className="h-3.5 w-3.5 text-gray-400" />
              {sequence.lead.email}
            </span>
          )}
          {sequence.lead.title && (
            <span className="text-sm text-gray-500">{sequence.lead.title}</span>
          )}
          {sequence.lead.icpScore != null && (
            <span className="text-sm text-gray-500">
              ICP: {Math.round(sequence.lead.icpScore)}
            </span>
          )}
        </CardContent>
      </Card>

      {/* Timeline */}
      <div className="space-y-0">
        {sequence.steps.map((step, index) => {
          const stepStatus = getStepStatus(step);
          const isLast = index === sequence.steps.length - 1;

          return (
            <div key={step.id} className="flex gap-4">
              {/* Timeline connector */}
              <div className="flex flex-col items-center">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-full border-2 ${
                    step.sentAt
                      ? "border-blue-200 bg-blue-50"
                      : "border-gray-200 bg-surface"
                  }`}
                >
                  <span className="text-sm font-semibold text-gray-500">
                    {step.stepNumber}
                  </span>
                </div>
                {!isLast && (
                  <div className="relative my-1 h-full min-h-[24px] w-px bg-gray-200">
                    {step.delayDays > 0 && (
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 whitespace-nowrap text-[10px] text-gray-400">
                        +{step.delayDays}d delay
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Step Card */}
              <Card className="mb-4 flex-1 border-gray-200 shadow-sm">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 text-gray-500">
                        {channelIcons[step.channel] || (
                          <Mail className="h-4 w-4" />
                        )}
                        <span className="text-xs font-medium capitalize">
                          {step.channel}
                        </span>
                      </div>
                      <Separator orientation="vertical" className="h-4" />
                      <div
                        className={`flex items-center gap-1 ${stepStatus.color}`}
                      >
                        {stepStatus.icon}
                        <span className="text-xs font-medium">
                          {stepStatus.label}
                        </span>
                      </div>
                    </div>
                    {step.sentAt && (
                      <span className="text-xs text-gray-400">
                        Sent {new Date(step.sentAt).toLocaleString()}
                      </span>
                    )}
                  </div>

                  {step.subject && (
                    <div className="mt-3">
                      <label className="text-[10px] font-medium uppercase tracking-wider text-gray-400">
                        Subject
                      </label>
                      <p className="mt-0.5 text-sm font-medium text-gray-900">
                        {step.subject}
                      </p>
                    </div>
                  )}

                  <div className="mt-3">
                    <label className="text-[10px] font-medium uppercase tracking-wider text-gray-400">
                      Body
                    </label>
                    <div className="mt-1 whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
                      {step.body}
                    </div>
                  </div>

                  {step.delayDays > 0 && (
                    <div className="mt-3 flex items-center gap-1 text-xs text-gray-400">
                      <Clock className="h-3 w-3" />
                      {step.delayDays} day{step.delayDays > 1 ? "s" : ""} after
                      previous step
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          );
        })}
      </div>

      {sequence.steps.length === 0 && (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-12">
            <Mail className="h-10 w-10 text-gray-300" />
            <h3 className="mt-3 text-lg font-medium text-gray-900">
              No steps in this sequence
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              This sequence has no email steps configured yet.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
