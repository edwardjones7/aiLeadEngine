"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Send,
  Edit,
  ExternalLink,
  Flame,
  AlertTriangle,
  ThumbsUp,
  ThumbsDown,
  Meh,
  Sparkles,
  Loader2,
  Clock,
  Mail,
  MailX,
  UserX,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface ReplyCardData {
  id: string;
  name: string;
  company: string;
  title: string | null;
  email: string | null;
  sentiment: string;
  replyText: string;
  suggestedResponse: string | null;
  replyDate: string;
  timingScore: string | null;
}

const sentimentConfig: Record<
  string,
  { label: string; color: string; bgColor: string; icon: React.ReactNode }
> = {
  positive: {
    label: "Positive",
    color: "text-green-700",
    bgColor: "bg-green-50",
    icon: <ThumbsUp className="h-3.5 w-3.5" />,
  },
  negative: {
    label: "Negative",
    color: "text-red-700",
    bgColor: "bg-red-50",
    icon: <ThumbsDown className="h-3.5 w-3.5" />,
  },
  neutral: {
    label: "Neutral",
    color: "text-gray-700",
    bgColor: "bg-gray-50",
    icon: <Meh className="h-3.5 w-3.5" />,
  },
  objection: {
    label: "Objection",
    color: "text-amber-700",
    bgColor: "bg-amber-50",
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
  },
  interested: {
    label: "Interested",
    color: "text-blue-700",
    bgColor: "bg-blue-50",
    icon: <Flame className="h-3.5 w-3.5" />,
  },
  ooo: {
    label: "Out of Office",
    color: "text-purple-700",
    bgColor: "bg-purple-50",
    icon: <Clock className="h-3.5 w-3.5" />,
  },
  bounce: {
    label: "Bounced",
    color: "text-red-700",
    bgColor: "bg-red-50",
    icon: <MailX className="h-3.5 w-3.5" />,
  },
  unsubscribe: {
    label: "Unsubscribed",
    color: "text-gray-700",
    bgColor: "bg-gray-100",
    icon: <UserX className="h-3.5 w-3.5" />,
  },
};

export function ReplyCard({ card }: { card: ReplyCardData }) {
  const [classifying, setClassifying] = useState(false);
  const [classification, setClassification] = useState<{
    sentiment: string;
    suggestedAction: string;
    suggestedResponse: string | null;
    summary: string;
    confidence: number;
  } | null>(null);

  const currentSentiment = classification?.sentiment || card.sentiment;
  const currentSuggestion = classification?.suggestedResponse || card.suggestedResponse;
  const sentimentInfo = sentimentConfig[currentSentiment] || sentimentConfig.neutral;

  const handleClassify = async () => {
    setClassifying(true);
    try {
      const res = await fetch("/api/replies/classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: card.id,
          replyText: card.replyText,
          originalSubject: "Outreach Email",
        }),
      });
      const data = await res.json();
      if (data.classification) {
        setClassification(data.classification);
      }
    } catch (error) {
      console.error("Classification failed:", error);
    } finally {
      setClassifying(false);
    }
  };

  return (
    <Card className="border-gray-200 shadow-sm">
      <CardContent className="p-5">
        {/* Reply header */}
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-gray-900">
                {card.name}
              </h3>
              <span className="text-xs text-gray-400">
                at {card.company}
              </span>
              <Badge
                className={`${sentimentInfo.bgColor} ${sentimentInfo.color} border-0 text-xs`}
              >
                {sentimentInfo.icon}
                <span className="ml-1">{sentimentInfo.label}</span>
              </Badge>
              {classification && (
                <span className="text-[10px] text-gray-400">
                  {Math.round(classification.confidence * 100)}% confidence
                </span>
              )}
            </div>
            {card.title && (
              <p className="mt-0.5 text-xs text-gray-500">
                {card.title}
              </p>
            )}
          </div>
          <span className="text-xs text-gray-400">
            {new Date(card.replyDate).toLocaleDateString()}
          </span>
        </div>

        {/* Reply text */}
        <div className="mt-3 rounded-lg bg-gray-50 p-4">
          <p className="text-sm leading-relaxed text-gray-700">
            {card.replyText}
          </p>
        </div>

        {/* AI Classification summary */}
        {classification?.summary && (
          <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3">
            <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-indigo-500">
              AI Analysis
            </p>
            <p className="text-sm text-gray-700">{classification.summary}</p>
            <p className="mt-1 text-xs text-indigo-600">
              Suggested: {classification.suggestedAction}
            </p>
          </div>
        )}

        {/* Suggested response */}
        {currentSuggestion && (
          <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/50 p-4">
            <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-blue-500">
              Suggested Response
            </p>
            <p className="text-sm leading-relaxed text-gray-700">
              {currentSuggestion}
            </p>
          </div>
        )}

        {/* Actions */}
        <div className="mt-4 flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleClassify}
            disabled={classifying}
            className="border-indigo-200 text-indigo-700 hover:bg-indigo-50"
          >
            {classifying ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="mr-2 h-3.5 w-3.5" />
            )}
            {classification ? "Re-classify" : "Classify with AI"}
          </Button>
          {currentSuggestion && (
            <Button size="sm" variant="default">
              <Send className="mr-2 h-3.5 w-3.5" />
              Send Suggested
            </Button>
          )}
          <Button size="sm" variant="outline">
            <Edit className="mr-2 h-3.5 w-3.5" />
            Edit & Send
          </Button>
          <Link href={`/leads/${card.id}`}>
            <Button size="sm" variant="ghost">
              <ExternalLink className="mr-2 h-3.5 w-3.5" />
              View Lead
            </Button>
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
