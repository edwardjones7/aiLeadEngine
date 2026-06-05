import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;

    const lead = await prisma.lead.findUnique({
      where: { id },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
        sequences: {
          orderBy: { createdAt: "desc" },
          include: {
            steps: {
              orderBy: { stepNumber: "asc" },
            },
          },
        },
        activities: {
          where: {
            type: { in: ["EMAIL_REPLIED", "EMAIL_SENT"] },
          },
          orderBy: { createdAt: "desc" },
          take: 20,
          include: {
            user: {
              select: { id: true, name: true, email: true },
            },
          },
        },
      },
    });

    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    // MEMBER can only see assigned leads
    if (session.user.role === "MEMBER" && lead.assignedToId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Generate Claude analysis/suggestion for the reply
    let analysis = null;
    try {
      const anthropicApiKey =
        process.env.ANTHROPIC_API_KEY ||
        (
          await prisma.systemSetting.findUnique({
            where: { key: "anthropicApiKey" },
            select: { value: true },
          })
        )?.value;

      if (anthropicApiKey) {
        const modelSetting = await prisma.systemSetting.findUnique({
          where: { key: "claudeModel" },
        });
        const model = modelSetting?.value || "claude-sonnet-4-20250514";

        // Find the latest reply activity for context
        const replyActivity = lead.activities.find((a) => a.type === "EMAIL_REPLIED");
        const replyContent = replyActivity?.description || "No reply content available";

        // Find the original outreach
        const latestSequence = lead.sequences[0];
        const originalEmail = latestSequence?.steps?.find((s) => s.sentAt)?.body || "No original email available";

        const prompt = `You are a B2B sales reply analyst. Analyze the following email reply and suggest a response.

Original Outreach:
${originalEmail}

Reply Received:
${replyContent}

Lead Context:
- Name: ${lead.firstName} ${lead.lastName}
- Company: ${lead.companyName}
- Title: ${lead.title || "Unknown"}
- ICP Score: ${lead.icpScore || "N/A"}

Provide a JSON response with:
- sentiment: "positive", "neutral", "negative", or "out_of_office"
- intent: Brief description of what the prospect wants
- suggestedResponse: A suggested reply message
- nextAction: Recommended next step (e.g., "book_meeting", "send_info", "follow_up", "disqualify")
- priority: "high", "medium", or "low"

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

        if (response.ok) {
          const result = await response.json();
          const content = result.content?.[0]?.text || "{}";
          try {
            analysis = JSON.parse(content);
          } catch {
            analysis = null;
          }
        }
      }
    } catch (err) {
      console.error("Error generating reply analysis:", err);
    }

    return NextResponse.json({
      lead,
      analysis,
    });
  } catch (error) {
    console.error("Error fetching reply detail:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
