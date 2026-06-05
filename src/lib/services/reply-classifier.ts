import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/prisma";
import { trackUsage, estimateCostCents } from "./cost-tracking";

// ============================================================
// Types
// ============================================================

export interface ReplyClassification {
  sentiment:
    | "positive"
    | "negative"
    | "neutral"
    | "objection"
    | "interested"
    | "ooo"
    | "bounce"
    | "unsubscribe";
  confidence: number;
  suggestedAction: string;
  suggestedResponse: string | null;
  summary: string;
}

interface ReplyContext {
  leadName: string;
  companyName: string;
  originalSubject: string;
}

interface ClassifyAndUpdateOptions {
  metadata?: Record<string, unknown>;
  userId?: string | null;
  occurredAt?: Date;
}

// ============================================================
// Client
// ============================================================

const client = new Anthropic();

const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-20250514";
const MAX_TOKENS = parseInt(process.env.CLAUDE_MAX_TOKENS || "4096", 10);

// ============================================================
// System Prompt
// ============================================================

const REPLY_CLASSIFICATION_SYSTEM_PROMPT = `You are an expert B2B sales communication analyst. Your job is to classify email replies to outbound sales messages so the sales team can prioritize and respond effectively.

You must respond with ONLY a valid JSON object (no markdown, no explanation outside JSON) with this exact structure:
{
  "sentiment": "<positive|negative|neutral|objection|interested|ooo|bounce|unsubscribe>",
  "confidence": <number between 0 and 1>,
  "suggestedAction": "<a specific, actionable next step for the sales rep>",
  "suggestedResponse": "<a draft reply the sales rep can send, or null if no reply is appropriate>",
  "summary": "<1-2 sentence summary of the reply and its intent>"
}

Sentiment Definitions:
- "positive": The prospect is clearly interested, agrees to a meeting, or expresses enthusiasm about learning more.
- "interested": The prospect shows curiosity or asks questions indicating potential buying interest, but has not committed to a next step.
- "objection": The prospect raises concerns about timing, budget, authority, need, or competition. These are addressable — not outright rejections.
- "negative": The prospect is clearly not interested, dismissive, or hostile. No reasonable path forward.
- "neutral": The reply is ambiguous, non-committal, or off-topic. Could go either way.
- "ooo": Out-of-office auto-reply, vacation notice, or temporary absence notification.
- "bounce": Email delivery failure, invalid address, mailbox full, or domain not found.
- "unsubscribe": The prospect explicitly asks to be removed from the mailing list, stop receiving emails, or otherwise opts out.

Confidence:
- 0.9-1.0: Very clear signal, unambiguous classification.
- 0.7-0.89: Strong signal with minor ambiguity.
- 0.5-0.69: Moderate confidence, could potentially be classified differently.
- Below 0.5: Low confidence, significant ambiguity.

Guidelines for suggestedAction:
- For "positive": Suggest booking a meeting immediately with a specific time proposal.
- For "interested": Suggest a follow-up that answers their question or provides the requested information.
- For "objection": Suggest an objection-handling response tailored to the specific concern raised.
- For "negative": Suggest a graceful close — thank them for their time and leave the door open.
- For "neutral": Suggest a clarifying follow-up to determine intent.
- For "ooo": Suggest setting a reminder to follow up after their return date if mentioned.
- For "bounce": Suggest verifying the email address or finding an alternate contact.
- For "unsubscribe": Suggest immediately removing them from all outreach sequences.

Guidelines for suggestedResponse:
- Keep responses under 100 words, conversational, and professional.
- For "ooo" and "bounce", set suggestedResponse to null (no reply needed).
- For "unsubscribe", set suggestedResponse to null (just remove them).
- For "negative", provide a brief, gracious response if appropriate, or null if the tone suggests any reply would be unwelcome.
- Personalize the response using the lead's name and company when relevant.`;

// ============================================================
// Helpers
// ============================================================

async function callClaude(
  systemPrompt: string,
  userMessage: string
): Promise<string> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    messages: [
      {
        role: "user",
        content: userMessage,
      },
    ],
    system: systemPrompt,
  });

  const textBlock = response.content.find((block) => block.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text response received from Claude");
  }

  // Track Claude SDK usage
  const inputTokens = response.usage?.input_tokens || 0;
  const outputTokens = response.usage?.output_tokens || 0;
  const costCents = estimateCostCents(
    {
      claudeInputTokens: inputTokens,
      claudeOutputTokens: outputTokens,
    },
    MODEL
  );

  void trackUsage({
    claudeInputTokens: inputTokens,
    claudeOutputTokens: outputTokens,
    estimatedCostCents: costCents,
  });

  return textBlock.text;
}

function parseJsonResponse<T>(text: string): T {
  // Try to extract JSON from the response, handling markdown code blocks
  const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const jsonString = jsonMatch ? jsonMatch[1].trim() : text.trim();

  try {
    return JSON.parse(jsonString) as T;
  } catch {
    throw new Error(
      `Failed to parse Claude response as JSON: ${jsonString.substring(0, 200)}...`
    );
  }
}

// ============================================================
// Reply Classification
// ============================================================

export async function classifyReply(
  replyText: string,
  context: ReplyContext
): Promise<ReplyClassification> {
  const userMessage = `Classify this email reply from a sales outreach sequence.

CONTEXT:
- Lead Name: ${context.leadName}
- Company: ${context.companyName}
- Original Email Subject: ${context.originalSubject}

REPLY TEXT:
${replyText}`;

  const response = await callClaude(
    REPLY_CLASSIFICATION_SYSTEM_PROMPT,
    userMessage
  );
  return parseJsonResponse<ReplyClassification>(response);
}

// ============================================================
// Classify and Update Lead
// ============================================================

export async function classifyAndUpdateLead(
  leadId: string,
  replyText: string,
  originalSubject: string,
  options: ClassifyAndUpdateOptions = {}
): Promise<ReplyClassification> {
  // 1. Fetch the lead from prisma
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
  });

  if (!lead) {
    throw new Error(`Lead not found: ${leadId}`);
  }

  // 2. Call classifyReply
  const classification = await classifyReply(replyText, {
    leadName: `${lead.firstName} ${lead.lastName}`,
    companyName: lead.companyName,
    originalSubject,
  });

  // 3. Create an activity record with the classification in metadata
  const baseMetadata: Record<string, unknown> = {
    sentiment: classification.sentiment,
    confidence: classification.confidence,
    suggestedAction: classification.suggestedAction,
    suggestedResponse: classification.suggestedResponse,
    summary: classification.summary,
    replyPreview: replyText.substring(0, 500),
    replyText,
    originalSubject,
  };

  await prisma.activity.create({
    data: {
      leadId: lead.id,
      userId: options.userId || null,
      type: "EMAIL_REPLIED",
      title: `Reply classified: ${classification.sentiment}`,
      description: replyText.substring(0, 1000),
      metadata: JSON.stringify({
        ...baseMetadata,
        ...(options.metadata || {}),
      }),
      ...(options.occurredAt ? { createdAt: options.occurredAt } : {}),
    },
  });

  // 4. Update lead status based on classification
  switch (classification.sentiment) {
    case "positive":
    case "interested":
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: "REPLIED" },
      });
      break;

    case "ooo":
      // Keep current status; the lead is temporarily unavailable
      // Create a note so the team knows to follow up later
      await prisma.activity.create({
        data: {
          leadId: lead.id,
          userId: options.userId || null,
          type: "LEAD_SCORED",
          title: "Out-of-office detected",
          description: `${lead.firstName} is out of office. ${classification.suggestedAction}`,
        },
      });
      break;

    case "bounce":
      // Keep status but create a note about the bounce
      await prisma.activity.create({
        data: {
          leadId: lead.id,
          userId: options.userId || null,
          type: "LEAD_SCORED",
          title: "Email bounced",
          description: `Email to ${lead.email || "unknown address"} bounced. ${classification.suggestedAction}`,
          metadata: JSON.stringify({ bounceDetected: true }),
        },
      });
      break;

    case "unsubscribe":
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: "ARCHIVED" },
      });
      break;

    case "negative":
      // Mark as rejected so the team stops outreach
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: "REJECTED" },
      });
      break;

    case "objection":
    case "neutral":
      // Keep current status; these need human judgment
      // The activity record already captures the classification
      break;
  }

  return classification;
}
