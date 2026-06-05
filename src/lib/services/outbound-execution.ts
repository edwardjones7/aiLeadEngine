import { prisma } from "@/lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;
const TERMINAL_LEAD_STATUSES = new Set([
  "REPLIED",
  "MEETING_BOOKED",
  "REJECTED",
  "ARCHIVED",
]);

interface OutboundConfig {
  enabled: boolean;
  maxSequencesPerRun: number;
  maxStepsPerRun: number;
  resendApiKey: string | null;
  outboundFromEmail: string | null;
  outboundReplyToEmail: string | null;
  emailWebhookUrl: string | null;
  linkedinWebhookUrl: string | null;
  phoneWebhookUrl: string | null;
}

export interface OutboundExecutionOptions {
  sequenceId?: string;
  sequenceIds?: string[];
  userId?: string | null;
  now?: Date;
  maxSequences?: number;
}

export interface OutboundExecutionResult {
  automationEnabled: boolean;
  sequencesScanned: number;
  sequencesCompleted: number;
  stepsExecuted: number;
  stepsFailed: number;
  stepsSkipped: number;
  channelBreakdown: Record<string, number>;
  errors: Array<{ sequenceId: string; stepId?: string; message: string }>;
}

type SequenceWithLeadAndSteps = {
  id: string;
  leadId: string;
  status: string;
  deployedAt: Date | null;
  createdAt: Date;
  totalSteps: number;
  currentStep: number;
  lead: {
    id: string;
    firstName: string;
    lastName: string;
    email: string | null;
    linkedinUrl: string | null;
    phone: string | null;
    title: string | null;
    companyName: string;
    industry: string | null;
    companyDomain: string | null;
    companyBrief: string | null;
    recommendedAngle: string | null;
    status: string;
  };
  steps: Array<{
    id: string;
    stepNumber: number;
    channel: string;
    subject: string | null;
    body: string;
    delayDays: number;
    sentAt: Date | null;
  }>;
};

interface DispatchResult {
  provider: string;
  externalId?: string;
}

function parseBoolean(value: string | null | undefined, fallback: boolean): boolean {
  if (value == null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "n", "off"].includes(normalized)) return false;
  return fallback;
}

function parseInteger(
  value: string | null | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = Number.parseInt(value || "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

async function getSystemSetting(key: string): Promise<string | null> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key },
    select: { value: true },
  });
  const value = setting?.value?.trim();
  return value || null;
}

async function resolveOutboundConfig(): Promise<OutboundConfig> {
  const [
    enabledSetting,
    maxSequencesSetting,
    maxStepsSetting,
    resendApiKeySetting,
    fromEmailSetting,
    replyToEmailSetting,
    emailWebhookSetting,
    linkedinWebhookSetting,
    phoneWebhookSetting,
  ] = await Promise.all([
    getSystemSetting("outboundAutomationEnabled"),
    getSystemSetting("outboundMaxSequencesPerRun"),
    getSystemSetting("outboundMaxStepsPerRun"),
    getSystemSetting("resendApiKey"),
    getSystemSetting("outboundFromEmail"),
    getSystemSetting("outboundReplyToEmail"),
    getSystemSetting("outboundEmailWebhookUrl"),
    getSystemSetting("outboundLinkedinWebhookUrl"),
    getSystemSetting("outboundPhoneWebhookUrl"),
  ]);

  return {
    enabled: parseBoolean(
      process.env.OUTBOUND_AUTOMATION_ENABLED || enabledSetting,
      true
    ),
    maxSequencesPerRun: parseInteger(
      process.env.OUTBOUND_MAX_SEQUENCES_PER_RUN || maxSequencesSetting,
      100,
      1,
      1000
    ),
    maxStepsPerRun: parseInteger(
      process.env.OUTBOUND_MAX_STEPS_PER_RUN || maxStepsSetting,
      250,
      1,
      5000
    ),
    resendApiKey:
      process.env.RESEND_API_KEY?.trim() || resendApiKeySetting || null,
    outboundFromEmail:
      process.env.OUTBOUND_FROM_EMAIL?.trim() ||
      fromEmailSetting ||
      null,
    outboundReplyToEmail:
      process.env.OUTBOUND_REPLY_TO_EMAIL?.trim() ||
      replyToEmailSetting ||
      null,
    emailWebhookUrl:
      process.env.OUTBOUND_EMAIL_WEBHOOK_URL?.trim() ||
      emailWebhookSetting ||
      null,
    linkedinWebhookUrl:
      process.env.OUTBOUND_LINKEDIN_WEBHOOK_URL?.trim() ||
      linkedinWebhookSetting ||
      null,
    phoneWebhookUrl:
      process.env.OUTBOUND_PHONE_WEBHOOK_URL?.trim() ||
      phoneWebhookSetting ||
      null,
  };
}

function renderLeadTemplate(
  template: string,
  lead: SequenceWithLeadAndSteps["lead"]
): string {
  const fullName = `${lead.firstName} ${lead.lastName}`.trim();
  const replacements: Record<string, string> = {
    firstName: lead.firstName || "",
    lastName: lead.lastName || "",
    fullName,
    companyName: lead.companyName || "",
    title: lead.title || "",
    industry: lead.industry || "",
    companyDomain: lead.companyDomain || "",
    email: lead.email || "",
    linkedinUrl: lead.linkedinUrl || "",
    recommendedAngle: lead.recommendedAngle || "",
    companyBrief: lead.companyBrief || "",
  };

  let output = template;
  for (const [key, value] of Object.entries(replacements)) {
    const regex = new RegExp(`{{\\s*${key}\\s*}}`, "gi");
    output = output.replace(regex, value);
  }
  return output;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function textToHtml(value: string): string {
  return `<div>${escapeHtml(value).replace(/\n/g, "<br/>")}</div>`;
}

async function postOutboundWebhook(
  url: string,
  payload: Record<string, unknown>
): Promise<DispatchResult> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Outbound webhook failed (${response.status}): ${body || response.statusText}`
    );
  }

  const json = await response
    .json()
    .catch(() => ({ id: undefined, messageId: undefined }));
  const externalId =
    typeof json?.id === "string"
      ? json.id
      : typeof json?.messageId === "string"
      ? json.messageId
      : undefined;

  return { provider: "webhook", externalId };
}

async function sendEmailViaResend(options: {
  apiKey: string;
  from: string;
  replyTo?: string | null;
  to: string;
  subject: string;
  body: string;
}): Promise<DispatchResult> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: options.from,
      to: [options.to],
      subject: options.subject,
      text: options.body,
      html: textToHtml(options.body),
      ...(options.replyTo ? { reply_to: options.replyTo } : {}),
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Resend API failed (${response.status}): ${body || response.statusText}`
    );
  }

  const json = await response.json().catch(() => ({ id: undefined }));
  return {
    provider: "resend",
    externalId: typeof json?.id === "string" ? json.id : undefined,
  };
}

async function incrementDailyMetrics(delta: {
  emailsSent?: number;
}): Promise<void> {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  await prisma.dailyMetrics.upsert({
    where: { date: today },
    create: {
      date: today,
      emailsSent: delta.emailsSent || 0,
    },
    update: {
      ...(delta.emailsSent ? { emailsSent: { increment: delta.emailsSent } } : {}),
    },
  });
}

function getStepDueAt(
  sequence: SequenceWithLeadAndSteps,
  stepNumber: number
): Date {
  const base = sequence.deployedAt || sequence.createdAt;
  const priorSteps = sequence.steps.filter((step) => step.stepNumber <= stepNumber);
  const cumulativeDelayDays = priorSteps.reduce(
    (sum, step) => sum + Math.max(0, step.delayDays || 0),
    0
  );
  return new Date(base.getTime() + cumulativeDelayDays * DAY_MS);
}

async function dispatchStep(
  sequence: SequenceWithLeadAndSteps,
  step: SequenceWithLeadAndSteps["steps"][number],
  config: OutboundConfig
): Promise<DispatchResult> {
  const channel = (step.channel || "email").toLowerCase().trim();
  const subject = renderLeadTemplate(
    step.subject || `Quick note for {{companyName}}`,
    sequence.lead
  );
  const body = renderLeadTemplate(step.body, sequence.lead);

  if (channel === "email") {
    if (!sequence.lead.email) {
      throw new Error("Lead has no email address");
    }

    if (config.emailWebhookUrl) {
      return postOutboundWebhook(config.emailWebhookUrl, {
        event: "outbound.email.send",
        sequenceId: sequence.id,
        stepId: step.id,
        lead: {
          id: sequence.lead.id,
          firstName: sequence.lead.firstName,
          lastName: sequence.lead.lastName,
          email: sequence.lead.email,
          companyName: sequence.lead.companyName,
          title: sequence.lead.title,
        },
        message: { subject, body },
      });
    }

    if (config.resendApiKey && config.outboundFromEmail) {
      return sendEmailViaResend({
        apiKey: config.resendApiKey,
        from: config.outboundFromEmail,
        replyTo: config.outboundReplyToEmail,
        to: sequence.lead.email,
        subject,
        body,
      });
    }

    throw new Error(
      "No email sender configured. Set RESEND_API_KEY + OUTBOUND_FROM_EMAIL or outboundEmailWebhookUrl."
    );
  }

  if (channel === "linkedin") {
    if (config.linkedinWebhookUrl) {
      return postOutboundWebhook(config.linkedinWebhookUrl, {
        event: "outbound.linkedin.send",
        sequenceId: sequence.id,
        stepId: step.id,
        lead: {
          id: sequence.lead.id,
          firstName: sequence.lead.firstName,
          lastName: sequence.lead.lastName,
          linkedinUrl: sequence.lead.linkedinUrl,
          companyName: sequence.lead.companyName,
          title: sequence.lead.title,
        },
        message: { body },
      });
    }
    return { provider: "manual-linkedin-task" };
  }

  if (channel === "phone") {
    if (config.phoneWebhookUrl) {
      return postOutboundWebhook(config.phoneWebhookUrl, {
        event: "outbound.phone.call",
        sequenceId: sequence.id,
        stepId: step.id,
        lead: {
          id: sequence.lead.id,
          firstName: sequence.lead.firstName,
          lastName: sequence.lead.lastName,
          phone: sequence.lead.phone,
          companyName: sequence.lead.companyName,
          title: sequence.lead.title,
        },
        script: body,
      });
    }
    return { provider: "manual-phone-task" };
  }

  throw new Error(`Unsupported sequence channel: ${step.channel}`);
}

async function markSequenceCompleted(
  sequence: SequenceWithLeadAndSteps,
  userId?: string | null
): Promise<void> {
  await prisma.sequence.update({
    where: { id: sequence.id },
    data: {
      status: "COMPLETED",
      currentStep: sequence.steps.length,
    },
  });

  if (sequence.lead.status === "DEPLOYED" || sequence.lead.status === "SEQUENCED") {
    await prisma.lead.update({
      where: { id: sequence.lead.id },
      data: { status: "NURTURE" },
    });
  }

  await prisma.activity.create({
    data: {
      leadId: sequence.lead.id,
      userId: userId || null,
      type: "STATUS_CHANGED",
      title: "Sequence completed",
      description: `All outreach steps finished for ${sequence.lead.firstName} ${sequence.lead.lastName}`,
      metadata: JSON.stringify({ sequenceId: sequence.id }),
    },
  });
}

export async function executeDueOutboundSteps(
  options: OutboundExecutionOptions = {}
): Promise<OutboundExecutionResult> {
  const now = options.now || new Date();
  const config = await resolveOutboundConfig();

  const summary: OutboundExecutionResult = {
    automationEnabled: config.enabled,
    sequencesScanned: 0,
    sequencesCompleted: 0,
    stepsExecuted: 0,
    stepsFailed: 0,
    stepsSkipped: 0,
    channelBreakdown: {},
    errors: [],
  };

  if (!config.enabled) {
    return summary;
  }

  const where: Record<string, unknown> = {
    status: "DEPLOYED",
  };

  if (options.sequenceId) {
    where.id = options.sequenceId;
  } else if (options.sequenceIds && options.sequenceIds.length > 0) {
    where.id = { in: options.sequenceIds };
  }

  const sequences = (await prisma.sequence.findMany({
    where,
    orderBy: { updatedAt: "asc" },
    take: options.maxSequences || config.maxSequencesPerRun,
    include: {
      lead: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          linkedinUrl: true,
          phone: true,
          title: true,
          companyName: true,
          industry: true,
          companyDomain: true,
          companyBrief: true,
          recommendedAngle: true,
          status: true,
        },
      },
      steps: {
        orderBy: { stepNumber: "asc" },
      },
    },
  })) as SequenceWithLeadAndSteps[];

  let remainingStepBudget = config.maxStepsPerRun;

  for (const sequence of sequences) {
    summary.sequencesScanned++;

    if (remainingStepBudget <= 0) break;

    if (TERMINAL_LEAD_STATUSES.has(sequence.lead.status)) {
      await markSequenceCompleted(sequence, options.userId || null);
      summary.sequencesCompleted++;
      continue;
    }

    const unsentSteps = sequence.steps.filter((step) => !step.sentAt);
    if (unsentSteps.length === 0) {
      await markSequenceCompleted(sequence, options.userId || null);
      summary.sequencesCompleted++;
      continue;
    }

    for (const step of unsentSteps) {
      if (remainingStepBudget <= 0) break;

      const dueAt = getStepDueAt(sequence, step.stepNumber);
      if (dueAt > now) {
        summary.stepsSkipped++;
        break;
      }

      try {
        const dispatch = await dispatchStep(sequence, step, config);
        await prisma.sequenceStep.update({
          where: { id: step.id },
          data: { sentAt: now },
        });

        const normalizedChannel = (step.channel || "email").toLowerCase();
        summary.stepsExecuted++;
        summary.channelBreakdown[normalizedChannel] =
          (summary.channelBreakdown[normalizedChannel] || 0) + 1;

        if (normalizedChannel === "email") {
          await incrementDailyMetrics({ emailsSent: 1 });
        }

        await prisma.activity.create({
          data: {
            leadId: sequence.lead.id,
            userId: options.userId || null,
            type: normalizedChannel === "email" ? "EMAIL_SENT" : "NOTE_ADDED",
            title:
              normalizedChannel === "email"
                ? `Outbound email sent (step ${step.stepNumber})`
                : `Outbound ${normalizedChannel} step executed`,
            description:
              normalizedChannel === "email"
                ? `${sequence.lead.firstName} ${sequence.lead.lastName} — step ${step.stepNumber}`
                : `${normalizedChannel} step ${step.stepNumber} for ${sequence.lead.firstName} ${sequence.lead.lastName}`,
            metadata: JSON.stringify({
              sequenceId: sequence.id,
              stepId: step.id,
              stepNumber: step.stepNumber,
              channel: normalizedChannel,
              provider: dispatch.provider,
              externalId: dispatch.externalId,
              dueAt: dueAt.toISOString(),
            }),
          },
        });

        remainingStepBudget--;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown outbound dispatch error";
        summary.stepsFailed++;
        summary.errors.push({
          sequenceId: sequence.id,
          stepId: step.id,
          message,
        });

        await prisma.activity.create({
          data: {
            leadId: sequence.lead.id,
            userId: options.userId || null,
            type: "NOTE_ADDED",
            title: `Outbound step failed (${step.channel})`,
            description: message,
            metadata: JSON.stringify({
              sequenceId: sequence.id,
              stepId: step.id,
              stepNumber: step.stepNumber,
              channel: step.channel,
              dueAt: dueAt.toISOString(),
            }),
          },
        });
      }
    }

    const refreshedStepCount = await prisma.sequenceStep.count({
      where: {
        sequenceId: sequence.id,
        sentAt: null,
      },
    });
    if (refreshedStepCount === 0) {
      await markSequenceCompleted(sequence, options.userId || null);
      summary.sequencesCompleted++;
    }
  }

  return summary;
}

export async function trackSequenceDeployed(count: number): Promise<void> {
  if (!count || count <= 0) return;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  await prisma.dailyMetrics.upsert({
    where: { date: today },
    create: {
      date: today,
      sequencesDeployed: count,
    },
    update: {
      sequencesDeployed: { increment: count },
    },
  });
}

