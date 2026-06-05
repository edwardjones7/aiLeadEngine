import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;

    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    if (session.user.role === "MEMBER" && lead.assignedToId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Get active ICP definition
    const icpDefinition = await prisma.icpDefinition.findFirst({
      where: { isActive: true },
    });

    if (!icpDefinition) {
      return NextResponse.json(
        { error: "No active ICP definition found" },
        { status: 400 }
      );
    }

    // Update status to SCORING
    await prisma.lead.update({
      where: { id },
      data: { status: "SCORING" },
    });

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
      throw new Error("Anthropic API key not configured");
    }

    const modelSetting = await prisma.systemSetting.findUnique({
      where: { key: "claudeModel" },
    });
    const model = modelSetting?.value || "claude-sonnet-4-20250514";

    const prompt = `You are an ICP (Ideal Customer Profile) scoring expert. Score the following lead against the ICP definition.

ICP Definition:
- Name: ${icpDefinition.name}
- Description: ${icpDefinition.richDescription}
- Target Titles: ${icpDefinition.targetTitles}
- Target Seniority: ${icpDefinition.targetSeniority}
- Company Size: ${icpDefinition.companySizeMin || "Any"} - ${icpDefinition.companySizeMax || "Any"}
- Target Industries: ${icpDefinition.targetIndustries}
- Target Locations: ${icpDefinition.targetLocations || "Any"}
- Pain Points: ${icpDefinition.painPoints}
- Buying Triggers: ${icpDefinition.buyingTriggers}
- Disqualifiers: ${icpDefinition.disqualifiers}

Lead Data:
- Name: ${lead.firstName} ${lead.lastName}
- Title: ${lead.title || "Unknown"}
- Seniority: ${lead.seniority || "Unknown"}
- Company: ${lead.companyName}
- Company Size: ${lead.companySize || "Unknown"}
- Industry: ${lead.industry || "Unknown"}
- Location: ${lead.companyLocation || "Unknown"}
- Company Description: ${lead.companyDescription || "N/A"}
- Company Brief: ${lead.companyBrief || "N/A"}
- Contact Brief: ${lead.contactBrief || "N/A"}
- Trigger Events: ${lead.triggerEvents || "N/A"}
- Tech Stack: ${lead.techStack || "N/A"}

Provide a JSON response with these fields:
- icpScore: A number from 0-100 representing how well this lead matches the ICP
- icpScoreReasoning: A detailed explanation of the score
- painSignals: An array of identified pain signals that match the ICP
- timingScore: One of "hot", "warm", or "nurture" based on buying signal strength
- timingReasoning: Explanation of the timing assessment

Return ONLY valid JSON, no markdown.`;

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": anthropicApiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!response.ok) {
      throw new Error(`Claude API error: ${response.statusText}`);
    }

    const result = await response.json();
    const content = result.content?.[0]?.text || "{}";

    let scoring: Record<string, unknown>;
    try {
      scoring = JSON.parse(content);
    } catch {
      throw new Error("Failed to parse scoring response");
    }

    const icpScore = typeof scoring.icpScore === "number" ? scoring.icpScore : 0;
    const newStatus = icpScore >= icpDefinition.scoreThreshold ? "QUALIFIED" : "DISQUALIFIED";

    // Update lead with scoring data
    const updatedLead = await prisma.lead.update({
      where: { id },
      data: {
        icpScore,
        icpScoreReasoning: (scoring.icpScoreReasoning as string) || null,
        painSignals: scoring.painSignals
          ? JSON.stringify(scoring.painSignals)
          : null,
        timingScore: (scoring.timingScore as string) || null,
        timingReasoning: (scoring.timingReasoning as string) || null,
        scoredAt: new Date(),
        status: newStatus,
      },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: id,
        userId: session.user.id,
        type: "LEAD_SCORED",
        title: `Lead scored: ${icpScore}/100`,
        description: `${newStatus === "QUALIFIED" ? "Qualified" : "Disqualified"} - ${scoring.icpScoreReasoning || ""}`,
        metadata: JSON.stringify({
          icpScore,
          timingScore: scoring.timingScore,
          status: newStatus,
        }),
      },
    });

    return NextResponse.json(updatedLead);
  } catch (error) {
    console.error("Error scoring lead:", error);

    // Reset status on error
    await prisma.lead.update({
      where: { id: params.id },
      data: { status: "DISCOVERED" },
    }).catch(() => {});

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
