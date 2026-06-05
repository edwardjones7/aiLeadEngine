import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Inbox } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ReplyCard } from "@/components/replies/reply-card";

interface RepliesPageProps {
  searchParams: Promise<{
    filter?: string;
  }>;
}

export default async function RepliesPage({ searchParams }: RepliesPageProps) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const params = await searchParams;
  const filter = params.filter || "all";

  // Fetch leads that have replied
  const repliedLeads = await prisma.lead.findMany({
    where: { status: "REPLIED" },
    orderBy: { updatedAt: "desc" },
    include: {
      sequences: {
        include: {
          steps: {
            where: {
              repliedAt: { not: null },
            },
            orderBy: { repliedAt: "desc" },
          },
        },
      },
      activities: {
        where: { type: "EMAIL_REPLIED" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  // Build reply cards with metadata
  const replyCards = repliedLeads.map((lead) => {
    const replyActivity = lead.activities[0];
    let metadata: { sentiment?: string; replyText?: string; suggestedResponse?: string } = {};
    if (replyActivity?.metadata) {
      try {
        metadata = JSON.parse(replyActivity.metadata);
      } catch {}
    }

    const sentiment = metadata.sentiment || "neutral";

    return {
      id: lead.id,
      name: `${lead.firstName} ${lead.lastName}`,
      company: lead.companyName,
      title: lead.title,
      email: lead.email,
      sentiment,
      replyText: metadata.replyText || replyActivity?.description || "Reply content not available",
      suggestedResponse: metadata.suggestedResponse || null,
      replyDate: (replyActivity?.createdAt || lead.updatedAt).toISOString(),
      timingScore: lead.timingScore,
    };
  });

  // Filter based on sentiment
  const filteredCards = replyCards.filter((card) => {
    if (filter === "hot") return card.sentiment === "positive" || card.timingScore === "hot" || card.sentiment === "interested";
    if (filter === "objections") return card.sentiment === "objection" || card.sentiment === "negative";
    if (filter === "ooo") return card.sentiment === "ooo";
    if (filter === "bounced") return card.sentiment === "bounce";
    return true;
  });

  const filters = [
    { value: "all", label: "All Replies" },
    { value: "hot", label: "Hot / Interested" },
    { value: "objections", label: "Objections" },
    { value: "ooo", label: "Out of Office" },
    { value: "bounced", label: "Bounced" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Reply Inbox</h1>
        <p className="mt-1 text-sm text-gray-500">
          {filteredCards.length} repl{filteredCards.length !== 1 ? "ies" : "y"}{" "}
          {filter !== "all" ? `(${filter})` : ""}
        </p>
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        {filters.map((f) => (
          <Link key={f.value} href={`/replies${f.value !== "all" ? `?filter=${f.value}` : ""}`}>
            <Badge
              variant={filter === f.value ? "default" : "outline"}
              className="cursor-pointer px-3 py-1 text-xs"
            >
              {f.label}
            </Badge>
          </Link>
        ))}
      </div>

      {/* Reply Cards */}
      {filteredCards.length === 0 ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-16">
            <Inbox className="h-12 w-12 text-gray-300" />
            <h3 className="mt-4 text-lg font-medium text-gray-900">
              No replies yet
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {filter !== "all"
                ? "No replies match this filter. Try a different filter."
                : "Replies from deployed sequences will appear here."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredCards.map((card) => (
            <ReplyCard key={card.id} card={card} />
          ))}
        </div>
      )}
    </div>
  );
}
