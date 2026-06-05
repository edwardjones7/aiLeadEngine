import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { MAX_BULK_OPERATIONS } from "@/lib/constants";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { ids } = body;

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json(
        { error: "ids array is required" },
        { status: 400 }
      );
    }

    if (ids.length > MAX_BULK_OPERATIONS) {
      return NextResponse.json(
        { error: `Maximum ${MAX_BULK_OPERATIONS} sequences can be deployed at once` },
        { status: 400 }
      );
    }

    // Get Instantly API key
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

    // Verify all sequences exist and are in APPROVED status
    const sequences = await prisma.sequence.findMany({
      where: {
        id: { in: ids },
        status: "APPROVED",
        ...(session.user.role === "MEMBER"
          ? { userId: session.user.id }
          : {}),
      },
      include: {
        steps: { orderBy: { stepNumber: "asc" } },
        lead: true,
      },
    });

    if (sequences.length === 0) {
      return NextResponse.json(
        { error: "No approved sequences found with the provided IDs" },
        { status: 400 }
      );
    }

    const results: { id: string; success: boolean; error?: string; campaignId?: string }[] = [];

    for (const sequence of sequences) {
      try {
        if (!sequence.lead.email) {
          results.push({ id: sequence.id, success: false, error: "Lead has no email" });
          continue;
        }

        // Create campaign in Instantly
        const campaignResponse = await fetch("https://api.instantly.ai/api/v1/campaign/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: apiKey,
            name: `${sequence.lead.firstName} ${sequence.lead.lastName} - ${sequence.lead.companyName}`,
          }),
        });

        if (!campaignResponse.ok) {
          results.push({ id: sequence.id, success: false, error: "Campaign creation failed" });
          continue;
        }

        const campaign = await campaignResponse.json();
        const campaignId = campaign.id || campaign.campaign_id;

        // Add lead to campaign
        const addLeadResponse = await fetch("https://api.instantly.ai/api/v1/lead/add", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: apiKey,
            campaign_id: campaignId,
            skip_if_in_workspace: false,
            leads: [
              {
                email: sequence.lead.email,
                first_name: sequence.lead.firstName,
                last_name: sequence.lead.lastName,
                company_name: sequence.lead.companyName,
              },
            ],
          }),
        });

        if (!addLeadResponse.ok) {
          results.push({
            id: sequence.id,
            success: false,
            error: `Lead add failed: ${addLeadResponse.statusText}`,
          });
          continue;
        }

        // Update sequence
        await prisma.sequence.update({
          where: { id: sequence.id },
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

        // Create activity log
        await prisma.activity.create({
          data: {
            leadId: sequence.leadId,
            userId: session.user.id,
            type: "SEQUENCE_DEPLOYED",
            title: "Sequence deployed (batch)",
            description: `Campaign ${campaignId} created for ${sequence.lead.firstName} ${sequence.lead.lastName}`,
            metadata: JSON.stringify({ sequenceId: sequence.id, campaignId, batch: true }),
          },
        });

        results.push({ id: sequence.id, success: true, campaignId });
      } catch (err) {
        results.push({
          id: sequence.id,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    const deployed = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;

    return NextResponse.json({
      deployed,
      failed,
      skipped: ids.length - sequences.length,
      results,
    });
  } catch (error) {
    console.error("Error batch deploying sequences:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
