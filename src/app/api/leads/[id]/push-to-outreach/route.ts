import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  OUTREACH_PUSH_ACTIVITY_TYPE,
  buildProspectData,
  loadOutreachSheetConfig,
  pushLeadToOutreachSheet,
} from "@/lib/services/outreach-sheet";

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

    const config = await loadOutreachSheetConfig();
    if (!config) {
      return NextResponse.json(
        {
          error:
            "Outreach sheet webhook not configured. Set the webhook URL under Admin > Settings > Outreach Sheet.",
        },
        { status: 400 }
      );
    }

    let force = false;
    let repId: string | null = null;
    try {
      const body = await request.json();
      force = body?.force === true;
      if (typeof body?.repId === "string" && body.repId) repId = body.repId;
    } catch {
      // No body — default behavior
    }

    let rep: { id: string; name: string } | null = null;
    if (repId) {
      rep = await prisma.salesRep.findFirst({
        where: { id: repId, status: "ACTIVE" },
        select: { id: true, name: true },
      });
      if (!rep) {
        return NextResponse.json(
          { error: "Selected rep not found or disabled" },
          { status: 400 }
        );
      }
    }

    // Guard against duplicates per DESTINATION: pushing to your own list and
    // pushing to a rep's sheet are separate — only block a repeat of the same
    // destination. Checks live rows, so a deleted row can be re-pushed.
    const existingRow = await prisma.prospect.findFirst({
      where: { leadId: id, repId: rep?.id ?? null },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (existingRow && !force) {
      return NextResponse.json(
        {
          error: rep
            ? `This lead is already on ${rep.name}'s sheet`
            : "This lead is already on the outreach sheet",
          alreadyPushed: true,
          pushedAt: existingRow.createdAt,
        },
        { status: 409 }
      );
    }
    const existingPush = existingRow;

    const result = await pushLeadToOutreachSheet(lead, config);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error || "Failed to push lead to outreach sheet" },
        { status: 502 }
      );
    }

    // Mirror the same row into the in-app Outreach table so the two views
    // stay correlated. The sheet push is authoritative — a mirror failure
    // logs but doesn't fail the request.
    try {
      const maxSort = await prisma.prospect.aggregate({
        _max: { sortOrder: true },
      });
      await prisma.prospect.create({
        data: {
          sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
          ...buildProspectData(lead),
          repId: rep?.id ?? null,
          leadId: lead.id,
        },
      });
    } catch (mirrorError) {
      console.error("Failed to mirror lead into Outreach table:", mirrorError);
    }

    await prisma.activity.create({
      data: {
        leadId: id,
        userId: session.user.id,
        type: OUTREACH_PUSH_ACTIVITY_TYPE,
        title: "Pushed to outreach sheet",
        description: rep
          ? `${lead.companyName} added to ${rep.name}'s outreach sheet`
          : `${lead.companyName} added to the cold-calling prospects list`,
        metadata: JSON.stringify({ repush: !!existingPush, repId: rep?.id ?? null }),
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error pushing lead to outreach sheet:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
