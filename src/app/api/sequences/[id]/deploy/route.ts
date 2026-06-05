import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  executeDueOutboundSteps,
  trackSequenceDeployed,
} from "@/lib/services/outbound-execution";

async function deployToInstantly(
  lead: {
    firstName: string;
    lastName: string;
    companyName: string;
    email: string;
  },
  apiKey: string
): Promise<{ campaignId: string }> {
  // Create campaign in Instantly
  const campaignResponse = await fetch("https://api.instantly.ai/api/v1/campaign/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      api_key: apiKey,
      name: `${lead.firstName} ${lead.lastName} - ${lead.companyName}`,
    }),
  });

  if (!campaignResponse.ok) {
    throw new Error(`Instantly campaign creation failed: ${campaignResponse.statusText}`);
  }

  const campaign = await campaignResponse.json();
  const campaignId = campaign.id || campaign.campaign_id;

  // Add lead to campaign
  const addLeadResponse = await fetch("https://api.instantly.ai/api/v1/lead/add", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      api_key: apiKey,
      campaign_id: campaignId,
      skip_if_in_workspace: false,
      leads: [
        {
          email: lead.email,
          first_name: lead.firstName,
          last_name: lead.lastName,
          company_name: lead.companyName,
        },
      ],
    }),
  });

  if (!addLeadResponse.ok) {
    throw new Error(`Instantly lead add failed: ${addLeadResponse.statusText}`);
  }

  return { campaignId };
}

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
      include: {
        steps: { orderBy: { stepNumber: "asc" } },
        lead: true,
      },
    });

    if (!sequence) {
      return NextResponse.json({ error: "Sequence not found" }, { status: 404 });
    }

    if (session.user.role === "MEMBER" && sequence.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (sequence.status !== "APPROVED") {
      return NextResponse.json(
        { error: "Only approved sequences can be deployed" },
        { status: 400 }
      );
    }

    const requiresEmail = sequence.steps.some(
      (step) => (step.channel || "").toLowerCase() === "email"
    );

    if (requiresEmail && !sequence.lead.email) {
      return NextResponse.json(
        { error: "This sequence has email steps but the lead has no email address" },
        { status: 400 }
      );
    }

    // Get Instantly API key (optional now — outbound engine can use other providers)
    const apiKey =
      process.env.INSTANTLY_API_KEY ||
      (
        await prisma.systemSetting.findUnique({
          where: { key: "instantlyApiKey" },
          select: { value: true },
        })
      )?.value;

    let campaignId: string | null = null;
    let instantlyError: string | null = null;
    if (requiresEmail && sequence.lead.email && apiKey) {
      try {
        const deployed = await deployToInstantly(
          {
            firstName: sequence.lead.firstName,
            lastName: sequence.lead.lastName,
            companyName: sequence.lead.companyName,
            email: sequence.lead.email,
          },
          apiKey
        );
        campaignId = deployed.campaignId;
      } catch (error) {
        instantlyError =
          error instanceof Error ? error.message : "Instantly deployment failed";
      }
    }

    // Update sequence
    const updatedSequence = await prisma.sequence.update({
      where: { id },
      data: {
        status: "DEPLOYED",
        deployedAt: new Date(),
        instantlyCampaignId: campaignId,
      },
    });

    // Update lead status
    await prisma.lead.update({
      where: { id: sequence.leadId },
      data: {
        status: "DEPLOYED",
        instantlyCampaignId: campaignId,
      },
    });

    await trackSequenceDeployed(1);

    const outboundRun = await executeDueOutboundSteps({
      sequenceId: sequence.id,
      userId: session.user.id,
      maxSequences: 1,
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: sequence.leadId,
        userId: session.user.id,
        type: "SEQUENCE_DEPLOYED",
        title: "Sequence deployed",
        description: `Deployed for ${sequence.lead.firstName} ${sequence.lead.lastName}${campaignId ? ` (Instantly campaign ${campaignId})` : ""}`,
        metadata: JSON.stringify({
          sequenceId: id,
          campaignId,
          requiresEmail,
          instantlyError,
          outboundRun,
        }),
      },
    });

    return NextResponse.json({
      ...updatedSequence,
      outboundRun,
      instantlyWarning: instantlyError,
    });
  } catch (error) {
    console.error("Error deploying sequence:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
