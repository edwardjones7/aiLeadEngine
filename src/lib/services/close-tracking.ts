import { prisma } from "@/lib/prisma";
import {
  classifyAndUpdateLead,
  type ReplyClassification,
} from "@/lib/services/reply-classifier";

type MessageDirection = "incoming" | "outgoing";

interface NormalizedCloseMessageEvent {
  eventType: string;
  direction: MessageDirection;
  externalMessageId: string | null;
  threadId: string | null;
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  occurredAt: Date;
  closeLeadId: string | null;
  closeContactId: string | null;
  overlordLeadId: string | null;
  contactEmail: string | null;
  sequenceId: string | null;
  stepId: string | null;
  stepNumber: number | null;
  raw: Record<string, unknown>;
}

export interface CloseMessageTrackingResult {
  status: "tracked" | "duplicate" | "ignored" | "not_found";
  direction?: MessageDirection;
  leadId?: string;
  closeLeadId?: string | null;
  externalMessageId?: string | null;
  classification?: ReplyClassification | null;
  message?: string;
}

const DEPLOY_ON_OUTBOUND_STATUSES = new Set([
  "DISCOVERED",
  "QUALIFIED",
  "ENRICHED",
  "SEQUENCED",
  "NURTURE",
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function getPath(source: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = source;

  for (const part of parts) {
    if (!current || typeof current !== "object" || Array.isArray(current)) {
      return null;
    }
    current = (current as Record<string, unknown>)[part];
  }

  return current;
}

function normalizeString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

function firstString(
  source: Record<string, unknown>,
  paths: string[]
): string | null {
  for (const path of paths) {
    const value = getPath(source, path);
    if (Array.isArray(value)) {
      for (const item of value) {
        const normalized = normalizeString(item);
        if (normalized) return normalized;
      }
      continue;
    }
    const normalized = normalizeString(value);
    if (normalized) return normalized;
  }
  return null;
}

function firstNumber(
  source: Record<string, unknown>,
  paths: string[]
): number | null {
  for (const path of paths) {
    const value = getPath(source, path);
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string") {
      const parsed = Number.parseInt(value, 10);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp);
}

function inferDirection(
  eventType: string,
  explicitDirection: string | null
): MessageDirection | null {
  const explicit = (explicitDirection || "").toLowerCase();
  if (explicit === "incoming" || explicit === "inbound") return "incoming";
  if (explicit === "outgoing" || explicit === "outbound") return "outgoing";

  const normalizedEventType = eventType.toLowerCase();
  if (
    normalizedEventType.includes("incoming") ||
    normalizedEventType.includes("received") ||
    normalizedEventType.includes("reply")
  ) {
    return "incoming";
  }
  if (
    normalizedEventType.includes("outgoing") ||
    normalizedEventType.includes("sent") ||
    normalizedEventType.includes("deliver")
  ) {
    return "outgoing";
  }

  return null;
}

function normalizeCloseMessageEvent(
  payload: unknown
): NormalizedCloseMessageEvent | null {
  const root = asRecord(payload);
  if (!root) return null;

  const nestedData = asRecord(root.data) || asRecord(root.payload);
  const eventData = nestedData || root;

  const eventType =
    firstString(root, ["eventType", "event", "type", "name"]) ||
    firstString(eventData, ["eventType", "event", "type", "name"]) ||
    "close.event";

  const direction = inferDirection(
    eventType,
    firstString(eventData, ["direction", "activity.direction"])
  );
  if (!direction) return null;

  const occurredAt =
    parseDate(
      firstString(eventData, [
        "occurredAt",
        "timestamp",
        "date_created",
        "date_sent",
        "activity.date_created",
        "activity.date_sent",
      ])
    ) || new Date();

  return {
    eventType,
    direction,
    externalMessageId: firstString(eventData, [
      "externalMessageId",
      "messageId",
      "message_id",
      "activity.id",
      "activity_id",
      "id",
    ]),
    threadId: firstString(eventData, [
      "threadId",
      "thread_id",
      "conversationId",
      "conversation_id",
    ]),
    subject:
      firstString(eventData, ["subject", "activity.subject", "message.subject"]) ||
      "",
    bodyText:
      firstString(eventData, [
        "replyText",
        "bodyText",
        "body_text",
        "body",
        "text",
        "snippet",
        "activity.body_text",
      ]) || "",
    bodyHtml: firstString(eventData, ["bodyHtml", "body_html", "activity.body_html"]),
    occurredAt,
    closeLeadId: firstString(eventData, [
      "closeLeadId",
      "leadId",
      "lead_id",
      "lead.id",
      "activity.lead_id",
    ]),
    closeContactId: firstString(eventData, [
      "closeContactId",
      "contactId",
      "contact_id",
      "contact.id",
      "activity.contact_id",
    ]),
    overlordLeadId: firstString(eventData, [
      "overlordLeadId",
      "lead.overlordLeadId",
      "metadata.leadId",
      "context.leadId",
    ]),
    contactEmail: firstString(eventData, [
      "contactEmail",
      "email",
      "contact.email",
      "lead.email",
      "activity.contact_email",
      "activity.to",
      "to",
      "from",
    ]),
    sequenceId: firstString(eventData, [
      "sequenceId",
      "metadata.sequenceId",
      "context.sequenceId",
    ]),
    stepId: firstString(eventData, ["stepId", "metadata.stepId", "context.stepId"]),
    stepNumber: firstNumber(eventData, [
      "stepNumber",
      "metadata.stepNumber",
      "context.stepNumber",
    ]),
    raw: root,
  };
}

async function getSystemSetting(key: string): Promise<string | null> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key },
    select: { value: true },
  });
  const value = setting?.value?.trim();
  return value || null;
}

function parseBoolean(value: string | null, fallback: boolean): boolean {
  if (value == null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function buildCloseMetadata(event: NormalizedCloseMessageEvent): Record<string, unknown> {
  return {
    provider: "close",
    channel: "email",
    sourceEventType: event.eventType,
    direction: event.direction,
    externalMessageId: event.externalMessageId,
    threadId: event.threadId,
    closeLeadId: event.closeLeadId,
    closeContactId: event.closeContactId,
    contactEmail: event.contactEmail,
    sequenceId: event.sequenceId,
    stepId: event.stepId,
    stepNumber: event.stepNumber,
    occurredAt: event.occurredAt.toISOString(),
  };
}

async function incrementDailyMetrics(delta: {
  emailsSent?: number;
  emailsReplied?: number;
}): Promise<void> {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  await prisma.dailyMetrics.upsert({
    where: { date: today },
    create: {
      date: today,
      emailsSent: delta.emailsSent || 0,
      emailsReplied: delta.emailsReplied || 0,
    },
    update: {
      ...(delta.emailsSent
        ? { emailsSent: { increment: delta.emailsSent } }
        : {}),
      ...(delta.emailsReplied
        ? { emailsReplied: { increment: delta.emailsReplied } }
        : {}),
    },
  });
}

async function resolveLeadForEvent(event: NormalizedCloseMessageEvent) {
  if (event.overlordLeadId) {
    const byId = await prisma.lead.findUnique({
      where: { id: event.overlordLeadId },
      select: { id: true, status: true, closeLeadId: true },
    });
    if (byId) return byId;
  }

  if (event.closeLeadId) {
    const byCloseLeadId = await prisma.lead.findFirst({
      where: { closeLeadId: event.closeLeadId },
      select: { id: true, status: true, closeLeadId: true },
    });
    if (byCloseLeadId) return byCloseLeadId;
  }

  if (event.contactEmail) {
    const byEmail = await prisma.lead.findFirst({
      where: {
        email: {
          equals: event.contactEmail,
          mode: "insensitive",
        },
      },
      select: { id: true, status: true, closeLeadId: true },
    });
    if (byEmail) return byEmail;
  }

  return null;
}

async function isDuplicateMessageActivity(
  leadId: string,
  direction: MessageDirection,
  externalMessageId: string | null
): Promise<boolean> {
  if (!externalMessageId) return false;

  const existing = await prisma.activity.findFirst({
    where: {
      leadId,
      type: direction === "incoming" ? "EMAIL_REPLIED" : "EMAIL_SENT",
      metadata: { contains: externalMessageId },
    },
    select: { id: true },
  });

  return !!existing;
}

async function updateStepTimestamps(
  leadId: string,
  event: NormalizedCloseMessageEvent
): Promise<void> {
  const timestamp = event.occurredAt;
  const isOutgoing = event.direction === "outgoing";

  if (event.stepId) {
    if (isOutgoing) {
      await prisma.sequenceStep.updateMany({
        where: { id: event.stepId, sentAt: null },
        data: { sentAt: timestamp },
      });
    } else {
      await prisma.sequenceStep.updateMany({
        where: { id: event.stepId, repliedAt: null },
        data: { repliedAt: timestamp },
      });
    }
    return;
  }

  if (event.sequenceId && event.stepNumber != null) {
    const explicitStep = await prisma.sequenceStep.findFirst({
      where: {
        sequenceId: event.sequenceId,
        stepNumber: event.stepNumber,
      },
      select: { id: true },
    });
    if (explicitStep) {
      if (isOutgoing) {
        await prisma.sequenceStep.updateMany({
          where: { id: explicitStep.id, sentAt: null },
          data: { sentAt: timestamp },
        });
      } else {
        await prisma.sequenceStep.updateMany({
          where: { id: explicitStep.id, repliedAt: null },
          data: { repliedAt: timestamp },
        });
      }
      return;
    }
  }

  const sequenceWhere = event.sequenceId
    ? { id: event.sequenceId, leadId }
    : { leadId };

  const sequence = await prisma.sequence.findFirst({
    where: sequenceWhere,
    orderBy: { updatedAt: "desc" },
    include: {
      steps: {
        where: {
          channel: { contains: "email", mode: "insensitive" },
          ...(isOutgoing ? { sentAt: null } : { sentAt: { not: null }, repliedAt: null }),
        },
        orderBy: { stepNumber: "asc" },
        take: 1,
      },
    },
  });

  const fallbackStep = sequence?.steps[0];
  if (!fallbackStep) return;

  if (isOutgoing) {
    await prisma.sequenceStep.updateMany({
      where: { id: fallbackStep.id, sentAt: null },
      data: { sentAt: timestamp },
    });
  } else {
    await prisma.sequenceStep.updateMany({
      where: { id: fallbackStep.id, repliedAt: null },
      data: { repliedAt: timestamp },
    });
  }
}

async function markLeadDeployedIfNeeded(leadId: string, currentStatus: string): Promise<void> {
  if (!DEPLOY_ON_OUTBOUND_STATUSES.has(currentStatus)) return;
  await prisma.lead.update({
    where: { id: leadId },
    data: { status: "DEPLOYED" },
  });
}

export async function resolveCloseWebhookSecret(): Promise<string | null> {
  const envSecret = process.env.CLOSE_WEBHOOK_SECRET?.trim();
  if (envSecret) return envSecret;

  const settingSecret =
    (await getSystemSetting("closeWebhookSecret")) ||
    (await getSystemSetting("closeWebhookSigningSecret"));

  return settingSecret || null;
}

export async function isCloseWebhookAuthorized(
  request: Request
): Promise<boolean> {
  const expected = await resolveCloseWebhookSecret();
  if (!expected) return false;

  const authHeader = request.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : null;
  const candidate =
    request.headers.get("x-close-webhook-secret") ||
    request.headers.get("x-webhook-secret") ||
    bearer ||
    new URL(request.url).searchParams.get("token") ||
    new URL(request.url).searchParams.get("secret");

  return (candidate || "") === expected;
}

export async function ingestCloseMessageEvent(
  payload: unknown
): Promise<CloseMessageTrackingResult> {
  const event = normalizeCloseMessageEvent(payload);
  if (!event) {
    return {
      status: "ignored",
      message: "Unsupported event payload (expected an incoming/outgoing email event).",
    };
  }

  const lead = await resolveLeadForEvent(event);
  if (!lead) {
    return {
      status: "not_found",
      direction: event.direction,
      closeLeadId: event.closeLeadId,
      externalMessageId: event.externalMessageId,
      message: "No matching lead found in Lead Engine.",
    };
  }

  if (
    await isDuplicateMessageActivity(
      lead.id,
      event.direction,
      event.externalMessageId
    )
  ) {
    return {
      status: "duplicate",
      direction: event.direction,
      leadId: lead.id,
      closeLeadId: event.closeLeadId,
      externalMessageId: event.externalMessageId,
      message: "Duplicate message event ignored.",
    };
  }

  const closeMetadata = buildCloseMetadata(event);

  if (event.direction === "outgoing") {
    await markLeadDeployedIfNeeded(lead.id, lead.status);
    await updateStepTimestamps(lead.id, event);

    await prisma.activity.create({
      data: {
        leadId: lead.id,
        type: "EMAIL_SENT",
        title: "Close email sent",
        description:
          event.subject ||
          event.bodyText ||
          "Outbound email sent via Close CRM",
        metadata: JSON.stringify({
          ...closeMetadata,
          subject: event.subject || null,
          bodyText: event.bodyText || null,
        }),
        createdAt: event.occurredAt,
      },
    });

    await incrementDailyMetrics({ emailsSent: 1 });

    return {
      status: "tracked",
      direction: event.direction,
      leadId: lead.id,
      closeLeadId: event.closeLeadId,
      externalMessageId: event.externalMessageId,
    };
  }

  await updateStepTimestamps(lead.id, event);

  const autoClassify = parseBoolean(
    await getSystemSetting("closeAutoClassifyReplies"),
    true
  );

  let classification: ReplyClassification | null = null;
  let classificationError: string | null = null;

  if (autoClassify && event.bodyText.trim()) {
    try {
      classification = await classifyAndUpdateLead(
        lead.id,
        event.bodyText,
        event.subject || "Close CRM Email",
        {
          metadata: closeMetadata,
          userId: null,
          occurredAt: event.occurredAt,
        }
      );
    } catch (error) {
      classificationError =
        error instanceof Error ? error.message : "Reply classification failed";
    }
  }

  if (!classification) {
    const fallbackText =
      event.bodyText ||
      `Reply received in Close CRM${classificationError ? ` (${classificationError})` : ""}`;

    await prisma.activity.create({
      data: {
        leadId: lead.id,
        type: "EMAIL_REPLIED",
        title: "Close reply received",
        description: fallbackText,
        metadata: JSON.stringify({
          ...closeMetadata,
          replyText: event.bodyText || null,
          classificationError,
          autoClassify,
        }),
        createdAt: event.occurredAt,
      },
    });

    if (!["REPLIED", "MEETING_BOOKED", "REJECTED", "ARCHIVED"].includes(lead.status)) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: { status: "REPLIED" },
      });
    }
  }

  await incrementDailyMetrics({ emailsReplied: 1 });

  return {
    status: "tracked",
    direction: event.direction,
    leadId: lead.id,
    closeLeadId: event.closeLeadId,
    externalMessageId: event.externalMessageId,
    classification,
    ...(classificationError ? { message: classificationError } : {}),
  };
}
