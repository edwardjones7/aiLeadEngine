import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveCloseApiKey } from "@/lib/services/close-key";
import { loadCloseSyncConfig, syncLeadToClose } from "@/lib/services/close";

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

    const closeKeyResult = await resolveCloseApiKey();
    if (!closeKeyResult.apiKey) {
      return NextResponse.json(
        { error: closeKeyResult.error || "Close CRM API key not configured" },
        { status: 400 }
      );
    }

    const syncConfig = await loadCloseSyncConfig();
    const syncResult = await syncLeadToClose(
      lead as Parameters<typeof syncLeadToClose>[0],
      syncConfig
    );
    const closeLeadId = syncResult.closeLeadId || lead.closeLeadId;

    // Update lead with Close data
    const updatedLead = await prisma.lead.update({
      where: { id },
      data: {
        closeLeadId,
        closeSyncedAt: new Date(),
        closeTags:
          syncResult.appliedTags.length > 0
            ? JSON.stringify(syncResult.appliedTags)
            : null,
      },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: id,
        userId: session.user.id,
        type: "CRM_SYNCED",
        title: `Synced to Close CRM (${syncResult.action})`,
        description: `Lead synced to Close CRM (ID: ${closeLeadId})`,
        metadata: JSON.stringify({
          closeLeadId,
          action: syncResult.action,
          syncType: syncResult.action,
          noteId: syncResult.noteId,
          appliedTags: syncResult.appliedTags,
          targetSmartViewName: syncResult.targetSmartViewName || null,
        }),
      },
    });

    return NextResponse.json(updatedLead);
  } catch (error) {
    console.error("Error syncing to Close:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
