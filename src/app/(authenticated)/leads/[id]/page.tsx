import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect, notFound } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Mail,
  Phone,
  Linkedin,
  Globe,
  MapPin,
  Sparkles,
  Send,
  X,
  ExternalLink,
  Flame,
  Sun,
  Snowflake,
  Target,
  Briefcase,
  Clock,
  FileText,
  Zap,
  MessageCircle,
  Share2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { LEAD_STATUSES } from "@/lib/constants";
import { EditLeadDialog } from "@/components/leads/edit-lead-dialog";
import { PushToOutreachButton } from "@/components/leads/push-to-outreach-button";
import { ReEnrichButton } from "@/components/leads/re-enrich-button";
import { LeadNotes } from "@/components/leads/lead-notes";
import { TierSelect } from "@/components/leads/tier-select";
import { OfferSelect } from "@/components/leads/offer-select";
import { OUTREACH_PUSH_ACTIVITY_TYPE } from "@/lib/services/outreach-sheet";
import { classifyWebPresence } from "@/lib/web-presence";

interface LeadDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { id } = await params;

  const lead = await prisma.lead.findUnique({
    where: { id },
    include: {
      assignedTo: true,
      createdBy: true,
      enrichmentData: {
        orderBy: { createdAt: "desc" },
        take: 10,
      },
      sequences: {
        orderBy: { createdAt: "desc" },
        include: { steps: true },
      },
      activities: {
        orderBy: { createdAt: "desc" },
        take: 20,
      },
    },
  });

  if (!lead) notFound();

  const outreachPush = await prisma.activity.findFirst({
    where: { leadId: id, type: OUTREACH_PUSH_ACTIVITY_TYPE },
    select: { id: true },
  });

  const statusDef = LEAD_STATUSES.find((s) => s.value === lead.status);
  const webPresence = classifyWebPresence(lead.companyDomain);

  const webPresenceStyles: Record<string, string> = {
    website: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
    placeholder: "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100",
    none: "border-gray-200 bg-gray-50 text-gray-500",
  };
  const webPresencePill = (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${webPresenceStyles[webPresence.kind]}`}
      title={
        webPresence.kind === "placeholder"
          ? `Relies on ${lead.companyDomain} instead of their own website — a core pain signal`
          : webPresence.kind === "none"
            ? "No website found — a core pain signal"
            : `Has their own website: ${lead.companyDomain}`
      }
    >
      <Globe className="h-3 w-3" />
      {webPresence.label}
    </span>
  );

  const getTimingBadge = (timing: string | null) => {
    switch (timing) {
      case "hot":
        return (
          <Badge className="bg-red-100 text-red-700 hover:bg-red-100">
            <Flame className="mr-1 h-3 w-3" />
            Hot
          </Badge>
        );
      case "warm":
        return (
          <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100">
            <Sun className="mr-1 h-3 w-3" />
            Warm
          </Badge>
        );
      case "nurture":
        return (
          <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100">
            <Snowflake className="mr-1 h-3 w-3" />
            Nurture
          </Badge>
        );
      default:
        return null;
    }
  };

  const parseSafe = (json: string | null): unknown[] => {
    if (!json) return [];
    try {
      return JSON.parse(json);
    } catch {
      return [];
    }
  };

  const painSignals = parseSafe(lead.painSignals) as Array<{
    signal?: string;
    strength?: string;
    source?: string;
  }>;
  const triggerEvents = parseSafe(lead.triggerEvents) as Array<{
    type?: string;
    title?: string;
    date?: string;
  }>;
  const techStack = parseSafe(lead.techStack) as string[];
  const recentNews = parseSafe(lead.recentNews) as Array<{
    title?: string;
    url?: string;
    date?: string;
  }>;
  const socialActivity = parseSafe(lead.socialActivity) as Array<{
    platform?: string;
    title?: string;
    snippet?: string;
    url?: string;
    date?: string;
  } | string>;

  return (
    <div className="space-y-6">
      {/* Back nav */}
      <Link
        href="/leads"
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Leads
      </Link>

      {/* Lead Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">
              {lead.firstName} {lead.lastName}
            </h1>
            <Badge variant="secondary">
              <span
                className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${statusDef?.color || "bg-gray-400"}`}
              />
              {statusDef?.label || lead.status}
            </Badge>
            {getTimingBadge(lead.timingScore)}
            {webPresence.url ? (
              <a href={webPresence.url} target="_blank" rel="noopener noreferrer">
                {webPresencePill}
              </a>
            ) : (
              webPresencePill
            )}
            <div className="flex flex-col items-start gap-1.5 self-center">
              <TierSelect leadId={lead.id} tier={lead.tier} />
              <OfferSelect leadId={lead.id} offer={lead.offer} />
            </div>
          </div>
          <div className="mt-2 flex items-center gap-4 text-sm text-gray-500">
            {lead.title && (
              <span className="flex items-center gap-1">
                <Briefcase className="h-3.5 w-3.5" />
                {lead.title}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5" />
              {lead.companyName}
            </span>
            {lead.icpScore != null && (
              <span className="flex items-center gap-1">
                <Target className="h-3.5 w-3.5" />
                ICP Score: {Math.round(lead.icpScore)}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <EditLeadDialog
            lead={{
              id: lead.id,
              firstName: lead.firstName,
              lastName: lead.lastName,
              email: lead.email,
              phone: lead.phone,
              title: lead.title,
              companyName: lead.companyName,
              companyDomain: lead.companyDomain,
              industry: lead.industry,
              companyLocation: lead.companyLocation,
              companyDescription: lead.companyDescription,
              status: lead.status,
            }}
          />
          <PushToOutreachButton
            leadId={lead.id}
            alreadyPushed={!!outreachPush}
          />
          <ReEnrichButton leadId={lead.id} />
          <Button variant="outline" size="sm">
            <Sparkles className="mr-2 h-3.5 w-3.5" />
            Generate Sequence
          </Button>
          <Button size="sm">
            <Send className="mr-2 h-3.5 w-3.5" />
            Push to Close
          </Button>
          <Button variant="outline" size="sm" className="text-red-600 hover:text-red-700">
            <X className="mr-2 h-3.5 w-3.5" />
            Reject
          </Button>
        </div>
      </div>

      {/* Contact Info Bar */}
      <Card className="border-gray-200 shadow-sm">
        <CardContent className="flex flex-wrap items-center gap-6 p-4">
          {lead.email && (
            <a
              href={`mailto:${lead.email}`}
              className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-blue-600"
            >
              <Mail className="h-4 w-4 text-gray-400" />
              {lead.email}
              {lead.emailVerified && (
                <Badge variant="secondary" className="ml-1 text-[10px]">
                  Verified
                </Badge>
              )}
            </a>
          )}
          {lead.phone && (
            <span className="flex items-center gap-1.5 text-sm text-gray-600">
              <Phone className="h-4 w-4 text-gray-400" />
              {lead.phone}
            </span>
          )}
          {lead.linkedinUrl && (
            <a
              href={lead.linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-blue-600"
            >
              <Linkedin className="h-4 w-4 text-gray-400" />
              LinkedIn
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {lead.companyDomain && (
            <a
              href={`https://${lead.companyDomain}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-blue-600"
            >
              <Globe className="h-4 w-4 text-gray-400" />
              {lead.companyDomain}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {lead.companyLocation && (
            <span className="flex items-center gap-1.5 text-sm text-gray-600">
              <MapPin className="h-4 w-4 text-gray-400" />
              {lead.companyLocation}
            </span>
          )}
        </CardContent>
      </Card>

      {/* Notes */}
      <LeadNotes leadId={lead.id} initialNotes={lead.notes || ""} />

      {/* Tabbed Content */}
      <Tabs defaultValue="intelligence" className="space-y-4">
        <TabsList>
          <TabsTrigger value="intelligence">Intelligence</TabsTrigger>
          <TabsTrigger value="sequences">
            Sequences ({lead.sequences.length})
          </TabsTrigger>
          <TabsTrigger value="activity">
            Activity ({lead.activities.length})
          </TabsTrigger>
          <TabsTrigger value="raw">Raw Data</TabsTrigger>
        </TabsList>

        {/* Intelligence Tab */}
        <TabsContent value="intelligence" className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Company Brief */}
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Building2 className="h-4 w-4 text-gray-500" />
                  Company Brief
                </CardTitle>
              </CardHeader>
              <CardContent>
                {lead.companyBrief ? (
                  <p className="text-sm leading-relaxed text-gray-600">
                    {lead.companyBrief}
                  </p>
                ) : (
                  <p className="text-sm text-gray-400">
                    No company brief available. Run enrichment to generate.
                  </p>
                )}
                {lead.companyDescription && (
                  <div className="mt-4">
                    <p className="text-xs font-medium text-gray-400 uppercase">
                      Company Description
                    </p>
                    <p className="mt-1 text-sm text-gray-500">
                      {lead.companyDescription}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Contact Brief */}
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Briefcase className="h-4 w-4 text-gray-500" />
                  Contact Brief
                </CardTitle>
              </CardHeader>
              <CardContent>
                {lead.contactBrief ? (
                  <p className="text-sm leading-relaxed text-gray-600">
                    {lead.contactBrief}
                  </p>
                ) : (
                  <p className="text-sm text-gray-400">
                    No contact brief available. Run enrichment to generate.
                  </p>
                )}
              </CardContent>
            </Card>

            {/* Recommended Angle */}
            {lead.recommendedAngle && (
              <Card className="border-gray-200 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Target className="h-4 w-4 text-gray-500" />
                    Recommended Angle
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-gray-600">
                    {lead.recommendedAngle}
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Competitive Intel */}
            {lead.competitiveIntel && (
              <Card className="border-gray-200 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Zap className="h-4 w-4 text-gray-500" />
                    Competitive Intelligence
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-gray-600">
                    {lead.competitiveIntel}
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Pain Signals */}
            {painSignals.length > 0 && (
              <Card className="border-gray-200 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Pain Signals</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {painSignals.map((signal, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-3 rounded-lg bg-gray-50 p-3"
                      >
                        <div className="flex-1">
                          <p className="text-sm font-medium text-gray-900">
                            {typeof signal === "string" ? signal : signal.signal || "Unknown signal"}
                          </p>
                          {typeof signal === "object" && signal.source && (
                            <p className="mt-0.5 text-xs text-gray-500">
                              Source: {signal.source}
                            </p>
                          )}
                        </div>
                        {typeof signal === "object" && signal.strength && (
                          <Badge
                            variant="secondary"
                            className={`text-xs ${
                              signal.strength === "strong"
                                ? "bg-red-50 text-red-700"
                                : signal.strength === "moderate"
                                  ? "bg-amber-50 text-amber-700"
                                  : "bg-gray-100 text-gray-600"
                            }`}
                          >
                            {signal.strength}
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Tech Stack */}
            {techStack.length > 0 && (
              <Card className="border-gray-200 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Tech Stack</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-2">
                    {techStack.map((tech, i) => (
                      <Badge
                        key={i}
                        variant="outline"
                        className="text-xs"
                      >
                        {String(tech)}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* ICP Score Reasoning */}
            {lead.icpScoreReasoning && (
              <Card className="border-gray-200 shadow-sm lg:col-span-2">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Target className="h-4 w-4 text-gray-500" />
                    ICP Score Reasoning
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-gray-600">
                    {lead.icpScoreReasoning}
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Trigger Events */}
            {triggerEvents.length > 0 && (
              <Card className="border-gray-200 shadow-sm lg:col-span-2">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Zap className="h-4 w-4 text-gray-500" />
                    Trigger Events
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {triggerEvents.map((event, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-3 rounded-lg bg-gray-50 p-3"
                    >
                      <Zap className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                      <div>
                        <p className="text-sm font-medium text-gray-900">
                          {event.title || event.type || "Event"}
                        </p>
                        {event.date && (
                          <p className="mt-0.5 text-xs text-gray-400">
                            {event.date}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {/* Recent News */}
            {recentNews.length > 0 && (
              <Card className="border-gray-200 shadow-sm lg:col-span-2">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Recent News</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {recentNews.map((news, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-3 rounded-lg bg-gray-50 p-3"
                    >
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                      <div>
                        <p className="text-sm font-medium text-gray-900">
                          {news.title || "News item"}
                        </p>
                        {news.date && (
                          <p className="mt-0.5 text-xs text-gray-400">
                            {news.date}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {/* Social Activity */}
            {socialActivity.length > 0 && (
              <Card className="border-gray-200 shadow-sm lg:col-span-2">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Share2 className="h-4 w-4 text-gray-500" />
                    Social Activity
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {socialActivity.map((item, i) => {
                    if (typeof item === "string") {
                      return (
                        <div
                          key={i}
                          className="flex items-start gap-3 rounded-lg bg-blue-50 p-3"
                        >
                          <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                          <p className="text-sm text-gray-700">{item}</p>
                        </div>
                      );
                    }
                    return (
                      <div
                        key={i}
                        className="flex items-start gap-3 rounded-lg bg-blue-50 p-3"
                      >
                        <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium text-gray-900 truncate">
                              {item.title || "Post"}
                            </p>
                            {item.platform && (
                              <Badge variant="secondary" className="text-[10px] shrink-0">
                                {item.platform}
                              </Badge>
                            )}
                          </div>
                          {item.snippet && (
                            <p className="mt-0.5 text-xs text-gray-500 line-clamp-2">
                              {item.snippet}
                            </p>
                          )}
                          {item.date && (
                            <p className="mt-0.5 text-xs text-gray-400">
                              {item.date}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Empty state for no enrichment */}
          {!lead.companyBrief &&
            !lead.contactBrief &&
            painSignals.length === 0 && (
              <Card className="border-gray-200 shadow-sm">
                <CardContent className="flex flex-col items-center py-12">
                  <Sparkles className="h-10 w-10 text-gray-300" />
                  <h3 className="mt-3 text-lg font-medium text-gray-900">
                    No intelligence data yet
                  </h3>
                  <p className="mt-1 text-sm text-gray-500">
                    Run enrichment to generate intelligence for this lead.
                  </p>
                  <ReEnrichButton
                    leadId={lead.id}
                    label="Start Enrichment"
                    sparkles
                    className="mt-4"
                  />
                </CardContent>
              </Card>
            )}
        </TabsContent>

        {/* Sequences Tab */}
        <TabsContent value="sequences" className="space-y-4">
          {lead.sequences.length === 0 ? (
            <Card className="border-gray-200 shadow-sm">
              <CardContent className="flex flex-col items-center py-12">
                <Send className="h-10 w-10 text-gray-300" />
                <h3 className="mt-3 text-lg font-medium text-gray-900">
                  No sequences yet
                </h3>
                <p className="mt-1 text-sm text-gray-500">
                  Generate a sequence to start outreach for this lead.
                </p>
                <Button variant="outline" className="mt-4">
                  <Sparkles className="mr-2 h-4 w-4" />
                  Generate Sequence
                </Button>
              </CardContent>
            </Card>
          ) : (
            lead.sequences.map((seq) => (
              <Link key={seq.id} href={`/sequences/${seq.id}`}>
                <Card className="border-gray-200 shadow-sm hover:border-gray-300 cursor-pointer">
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-gray-900">
                            Sequence #{seq.id.slice(-6)}
                          </h3>
                          <Badge variant="secondary" className="text-xs">
                            {seq.status}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-gray-500">
                          {seq.messagingFramework || "Custom"} framework |{" "}
                          {seq.steps.length} steps
                        </p>
                      </div>
                      <span className="text-xs text-gray-400">
                        {new Date(seq.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))
          )}
        </TabsContent>

        {/* Activity Tab */}
        <TabsContent value="activity">
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="p-5">
              {lead.activities.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">
                  No activity recorded yet.
                </p>
              ) : (
                <div className="space-y-4">
                  {lead.activities.map((activity, i) => (
                    <div key={activity.id} className="flex gap-4">
                      <div className="flex flex-col items-center">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100">
                          <Clock className="h-4 w-4 text-gray-500" />
                        </div>
                        {i < lead.activities.length - 1 && (
                          <div className="mt-1 h-full w-px bg-gray-200" />
                        )}
                      </div>
                      <div className="pb-6">
                        <p className="text-sm font-medium text-gray-900">
                          {activity.title}
                        </p>
                        {activity.description && (
                          <p className="mt-0.5 text-xs text-gray-500">
                            {activity.description}
                          </p>
                        )}
                        <p className="mt-1 text-xs text-gray-400">
                          {new Date(activity.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Raw Data Tab */}
        <TabsContent value="raw" className="space-y-4">
          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Lead Record</CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="max-h-96 overflow-auto rounded-lg bg-gray-50 p-4 text-xs text-gray-600">
                {JSON.stringify(
                  {
                    id: lead.id,
                    firstName: lead.firstName,
                    lastName: lead.lastName,
                    email: lead.email,
                    phone: lead.phone,
                    title: lead.title,
                    seniority: lead.seniority,
                    companyName: lead.companyName,
                    companyDomain: lead.companyDomain,
                    companySize: lead.companySize,
                    industry: lead.industry,
                    companyLocation: lead.companyLocation,
                    icpScore: lead.icpScore,
                    timingScore: lead.timingScore,
                    status: lead.status,
                    source: lead.source,
                    apolloPersonId: lead.apolloPersonId,
                    apolloOrgId: lead.apolloOrgId,
                    closeLeadId: lead.closeLeadId,
                    createdAt: lead.createdAt,
                    updatedAt: lead.updatedAt,
                    enrichedAt: lead.enrichedAt,
                  },
                  null,
                  2
                )}
              </pre>
            </CardContent>
          </Card>

          {lead.enrichmentData.length > 0 && (
            <Card className="border-gray-200 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Enrichment Sources ({lead.enrichmentData.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {lead.enrichmentData.map((data) => (
                  <div key={data.id} className="rounded-lg bg-gray-50 p-3">
                    <div className="flex items-center justify-between">
                      <Badge variant="secondary" className="text-xs">
                        {data.source}
                      </Badge>
                      <span className="text-xs text-gray-400">
                        {new Date(data.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">
                      Query: {data.query}
                    </p>
                    <pre className="mt-2 max-h-32 overflow-auto text-xs text-gray-500">
                      {data.rawData.slice(0, 500)}
                      {data.rawData.length > 500 ? "..." : ""}
                    </pre>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
