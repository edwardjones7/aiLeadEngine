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

    const sequence = await prisma.sequence.findUnique({
      where: { id },
      include: { lead: true },
    });

    if (!sequence) {
      return NextResponse.json({ error: "Sequence not found" }, { status: 404 });
    }

    if (session.user.role === "MEMBER" && sequence.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (sequence.status !== "DEPLOYED") {
      return NextResponse.json(
        { error: "Only deployed sequences can be paused" },
        { status: 400 }
      );
    }

    // Pause in Instantly if campaign exists
    if (sequence.instantlyCampaignId) {
      const apiKey =
        process.env.INSTANTLY_API_KEY ||
        (
          await prisma.systemSetting.findUnique({
            where: { key: "instantlyApiKey" },
            select: { value: true },
          })
        )?.value;

      if (apiKey) {
        try {
          await fetch("https://api.instantly.ai/api/v1/campaign/update/status", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              api_key: apiKey,
              campaign_id: sequence.instantlyCampaignId,
              status: false,
            }),
          });
        } catch (err) {
          console.error("Error pausing Instantly campaign:", err);
        }
      }
    }

    const updatedSequence = await prisma.sequence.update({
      where: { id },
      data: { status: "PAUSED" },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: sequence.leadId,
        userId: session.user.id,
        type: "STATUS_CHANGED",
        title: "Sequence paused",
        description: `Sequence for ${sequence.lead.firstName} ${sequence.lead.lastName} paused`,
        metadata: JSON.stringify({ sequenceId: id }),
      },
    });

    return NextResponse.json(updatedSequence);
  } catch (error) {
    console.error("Error pausing sequence:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
