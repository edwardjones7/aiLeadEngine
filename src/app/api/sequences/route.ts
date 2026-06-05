import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/constants";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
    const limit = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, parseInt(searchParams.get("limit") || String(DEFAULT_PAGE_SIZE)))
    );
    const status = searchParams.get("status");
    const userId = searchParams.get("userId");
    const leadId = searchParams.get("leadId");

    const where: Record<string, unknown> = {};

    // For MEMBER role, only show their sequences
    if (session.user.role === "MEMBER") {
      where.userId = session.user.id;
    }

    if (status) {
      where.status = status;
    }

    if (userId && session.user.role === "ADMIN") {
      where.userId = userId;
    }

    if (leadId) {
      where.leadId = leadId;
    }

    const [sequences, total] = await Promise.all([
      prisma.sequence.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          lead: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              companyName: true,
              title: true,
            },
          },
          user: {
            select: { id: true, name: true, email: true },
          },
          _count: {
            select: { steps: true },
          },
        },
      }),
      prisma.sequence.count({ where }),
    ]);

    return NextResponse.json({
      sequences,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error("Error listing sequences:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { leadId, frameworkId } = body;
    const preferredChannelsInput = Array.isArray(body.channels)
      ? body.channels
      : [];

    if (!leadId) {
      return NextResponse.json(
        { error: "leadId is required" },
        { status: 400 }
      );
    }

    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    if (session.user.role === "MEMBER" && lead.assignedToId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Get framework if provided
    let framework = null;
    if (frameworkId) {
      framework = await prisma.messagingFramework.findUnique({
        where: { id: frameworkId },
      });
    } else {
      // Use first active framework
      framework = await prisma.messagingFramework.findFirst({
        where: { isActive: true },
      });
    }

    // Get API key
    const anthropicApiKey =
      process.env.ANTHROPIC_API_KEY ||
      (
        await prisma.systemSetting.findUnique({
          where: { key: "anthropicApiKey" },
          select: { value: true },
        })
      )?.value;

    if (!anthropicApiKey) {
      return NextResponse.json(
        { error: "Anthropic API key not configured" },
        { status: 400 }
      );
    }

    const modelSetting = await prisma.systemSetting.findUnique({
      where: { key: "claudeModel" },
    });
    const model = modelSetting?.value || "claude-sonnet-4-20250514";

    const allowedChannels = new Set(["email", "linkedin", "phone"]);
    const preferredChannels = preferredChannelsInput
      .map((channel: unknown) => String(channel || "").trim().toLowerCase())
      .filter((channel: string) => allowedChannels.has(channel));

    const inferredChannels = ["email"];
    if (lead.linkedinUrl) inferredChannels.push("linkedin");
    if (lead.phone) inferredChannels.push("phone");

    const channels = preferredChannels.length > 0 ? preferredChannels : inferredChannels;

    const maxStepsSetting = await prisma.systemSetting.findUnique({
      where: { key: "maxSequenceSteps" },
      select: { value: true },
    });
    const parsedMaxSteps = parseInt(maxStepsSetting?.value || "5", 10);
    const maxSteps = Number.isFinite(parsedMaxSteps)
      ? Math.max(3, Math.min(parsedMaxSteps, 8))
      : 5;

    const delaySetting = await prisma.systemSetting.findUnique({
      where: { key: "emailDelayDays" },
      select: { value: true },
    });
    const parsedDelay = parseInt(delaySetting?.value || "3", 10);
    const defaultDelayDays = Number.isFinite(parsedDelay)
      ? Math.max(1, Math.min(parsedDelay, 14))
      : 3;

    const frameworkGuide = framework
      ? `Messaging Framework:
- Name: ${framework.name}
- Category: ${framework.category}
- Template Structure (JSON): ${framework.templateStructure}
- Tone Guidance: ${framework.exampleOutput || "Professional and concise"}`
      : "No explicit framework selected. Use a best-practice multi-channel cold outbound flow.";

    const channelGuide = channels
      .map((channel: string, index: number) => {
        if (index === 0) return `${index + 1}. ${channel} (opening touch)`;
        return `${index + 1}. ${channel} (follow-up touch)`;
      })
      .join("\n");

    const prompt = `You are an expert B2B outbound strategist and copywriter. Generate a personalized, multi-channel outreach sequence for this lead.

Lead Information:
- Name: ${lead.firstName} ${lead.lastName}
- Title: ${lead.title || "Unknown"}
- Company: ${lead.companyName}
- Industry: ${lead.industry || "Unknown"}
- Company Brief: ${lead.companyBrief || "N/A"}
- Contact Brief: ${lead.contactBrief || "N/A"}
- Recommended Angle: ${lead.recommendedAngle || "N/A"}
- Pain Signals: ${lead.painSignals || "N/A"}
- Timing: ${lead.timingScore || "Unknown"}
- LinkedIn URL: ${lead.linkedinUrl || "N/A"}
- Phone: ${lead.phone || "N/A"}

${frameworkGuide}

Allowed channels for this lead: ${channels.join(", ")}
Preferred ordering guidance:
${channelGuide}

Sequence requirements:
- Create 3 to ${maxSteps} steps.
- Step 1 should be delayDays=0.
- Every next step should have delayDays >= 1 (use ${defaultDelayDays} as default cadence).
- Use channel variety when possible.
- Include at least 2 email touches if email is allowed.
- Include at least 1 LinkedIn touch if linkedin is allowed.
- Include at least 1 phone touch if phone is allowed.
- Email steps require a subject.
- LinkedIn/phone steps should omit subject.
- Each step must be a distinct angle (not repetitive).
- Keep email bodies under 140 words.
- Keep LinkedIn messages under 500 chars.
- Keep phone steps as concise call scripts (3-5 lines).

Each step must have:
- stepNumber (1-based)
- channel: one of ${channels.join(", ")}
- subject: Email subject line (personalized)
- body: Email body (personalized, concise, value-driven)
- delayDays: Days to wait before sending this step (0 for first step)

Return ONLY valid JSON with this structure:
{
  "steps": [
    { "stepNumber": 1, "channel": "email", "subject": "...", "body": "...", "delayDays": 0 },
    ...
  ]
}`;

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": anthropicApiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!response.ok) {
      throw new Error(`Claude API error: ${response.statusText}`);
    }

    const result = await response.json();
    const content = result.content?.[0]?.text || "{}";

    let generated: { steps: Array<{ stepNumber: number; channel: string; subject?: string; body: string; delayDays: number }> };
    try {
      generated = JSON.parse(content);
    } catch {
      throw new Error("Failed to parse generated sequence");
    }

    if (!generated.steps || !Array.isArray(generated.steps)) {
      throw new Error("Invalid sequence format returned");
    }

    const sanitizedSteps = generated.steps
      .map((step, index) => {
        const channel = String(step.channel || "email").toLowerCase();
        if (!allowedChannels.has(channel)) return null;
        if (!channels.includes(channel)) return null;

        const stepNumber = Number.isFinite(step.stepNumber)
          ? Math.max(1, Math.floor(step.stepNumber))
          : index + 1;
        const delayDays = Number.isFinite(step.delayDays)
          ? Math.max(0, Math.floor(step.delayDays))
          : index === 0
          ? 0
          : defaultDelayDays;

        const body = String(step.body || "").trim();
        if (!body) return null;

        const subject =
          channel === "email" ? String(step.subject || "").trim() || null : null;

        return {
          stepNumber,
          channel,
          subject,
          body,
          delayDays,
        };
      })
      .filter(
        (
          step
        ): step is {
          stepNumber: number;
          channel: string;
          subject: string | null;
          body: string;
          delayDays: number;
        } => step !== null
      )
      .sort((a, b) => a.stepNumber - b.stepNumber)
      .slice(0, maxSteps)
      .map((step, index) => ({
        ...step,
        stepNumber: index + 1,
        delayDays: index === 0 ? 0 : Math.max(1, step.delayDays || defaultDelayDays),
      }));

    if (sanitizedSteps.length === 0) {
      throw new Error("AI returned no usable sequence steps");
    }

    // Create sequence and steps in a transaction
    const sequence = await prisma.$transaction(async (tx) => {
      const seq = await tx.sequence.create({
        data: {
          leadId,
          userId: session.user.id,
          status: "DRAFT",
          messagingFramework: framework?.name || null,
          totalSteps: sanitizedSteps.length,
        },
      });

      for (const step of sanitizedSteps) {
        await tx.sequenceStep.create({
          data: {
            sequenceId: seq.id,
            stepNumber: step.stepNumber,
            channel: step.channel || "email",
            subject: step.subject || null,
            body: step.body,
            delayDays: step.delayDays || 0,
          },
        });
      }

      // Update lead status
      await tx.lead.update({
        where: { id: leadId },
        data: { status: "SEQUENCED" },
      });

      // Update framework usage count
      if (framework) {
        await tx.messagingFramework.update({
          where: { id: framework.id },
          data: { timesUsed: { increment: 1 } },
        });
      }

      return seq;
    });

    // Fetch the complete sequence with steps
    const fullSequence = await prisma.sequence.findUnique({
      where: { id: sequence.id },
      include: {
        steps: { orderBy: { stepNumber: "asc" } },
        lead: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            companyName: true,
          },
        },
      },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId,
        userId: session.user.id,
        type: "SEQUENCE_CREATED",
        title: "Sequence generated",
        description: `${sanitizedSteps.length}-step sequence created for ${lead.firstName} ${lead.lastName}`,
        metadata: JSON.stringify({
          sequenceId: sequence.id,
          steps: sanitizedSteps.length,
          channels,
          framework: framework?.name || null,
        }),
      },
    });

    return NextResponse.json(fullSequence, { status: 201 });
  } catch (error) {
    console.error("Error creating sequence:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
