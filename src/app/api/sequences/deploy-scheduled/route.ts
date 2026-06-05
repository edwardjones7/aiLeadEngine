import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";

async function deployToInstantly(
  lead: {
    email: string;
    firstName: string;
    lastName: string;
    companyName: string;
  },
  apiKey: string
): Promise<{ campaignId: string }> {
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

/**
 * POST /api/sequences/deploy-scheduled — Deploy all sequences that are past their scheduled time
 * Can be called by a cron job or manually
 */
export async function POST(request: Request) {
  const cronSecret = request.headers.get("authorization")?.replace("Bearer ", "");
  const isCronAuth = !!(cronSecret && cronSecret === process.env.CRON_SECRET);

  const session = isCronAuth ? null : await auth();
  if (!isCronAuth && !session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isCronAuth && session?.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const now = new Date();

    const apiKey =
      process.env.INSTANTLY_API_KEY ||
      (
        await prisma.systemSetting.findUnique({
          where: { key: "instantlyApiKey" },
          select: { value: true },
        })
      )?.value;

    if (!apiKey) {
      return NextResponse.json(
        { error: "Instantly API key not configured" },
        { status: 400 }
      );
    }

    // Find sequences ready to deploy
    const readySequences = await prisma.sequence.findMany({
      where: {
        scheduledFor: { lte: now },
        status: "APPROVED",
        deployedAt: null,
      },
      include: {
        lead: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            companyName: true,
            email: true,
          },
        },
      },
    });

    if (readySequences.length === 0) {
      return NextResponse.json({ deployed: 0, message: "No sequences ready for deployment" });
    }

    const results: Array<{
      id: string;
      leadId: string;
      leadName: string;
      success: boolean;
      campaignId?: string;
      error?: string;
    }> = [];

    for (const sequence of readySequences) {
      const leadName = `${sequence.lead.firstName} ${sequence.lead.lastName}`;
      try {
        if (!sequence.lead.email) {
          results.push({
            id: sequence.id,
            leadId: sequence.lead.id,
            leadName,
            success: false,
            error: "Lead must have an email address to deploy",
          });
          continue;
        }

        const { campaignId } = await deployToInstantly(
          {
            email: sequence.lead.email,
            firstName: sequence.lead.firstName,
            lastName: sequence.lead.lastName,
            companyName: sequence.lead.companyName,
          },
          apiKey
        );

        await prisma.sequence.update({
          where: { id: sequence.id },
          data: {
            status: "DEPLOYED",
            deployedAt: now,
            instantlyCampaignId: campaignId,
          },
        });

        await prisma.lead.update({
          where: { id: sequence.lead.id },
          data: {
            status: "DEPLOYED",
            instantlyCampaignId: campaignId,
          },
        });

        await prisma.activity.create({
          data: {
            leadId: sequence.lead.id,
            userId: session?.user?.id || null,
            type: "SEQUENCE_DEPLOYED",
            title: "Scheduled sequence deployed",
            description: `Campaign ${campaignId} created for ${leadName}`,
            metadata: JSON.stringify({
              sequenceId: sequence.id,
              scheduledFor: sequence.scheduledFor,
              campaignId,
            }),
          },
        });

        results.push({
          id: sequence.id,
          leadId: sequence.lead.id,
          leadName,
          success: true,
          campaignId,
        });
      } catch (error) {
        results.push({
          id: sequence.id,
          leadId: sequence.lead.id,
          leadName,
          success: false,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    const deployed = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;

    return NextResponse.json({
      deployed,
      failed,
      sequences: results,
    });
  } catch (error) {
    console.error("Error deploying scheduled sequences:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
