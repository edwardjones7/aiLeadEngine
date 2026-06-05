import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function PUT(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;
    const body = await request.json();
    const { status } = body;

    if (!status) {
      return NextResponse.json(
        { error: "Status is required" },
        { status: 400 }
      );
    }

    const validStatuses = [
      "DISCOVERED", "SCORING", "QUALIFIED", "DISQUALIFIED",
      "ENRICHING", "ENRICHED", "SEQUENCED", "DEPLOYED",
      "REPLIED", "MEETING_BOOKED", "NURTURE", "REJECTED", "ARCHIVED",
    ];

    if (!validStatuses.includes(status)) {
      return NextResponse.json(
        { error: "Invalid status" },
        { status: 400 }
      );
    }

    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    // MEMBER can only update assigned leads
    if (session.user.role === "MEMBER" && lead.assignedToId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const previousStatus = lead.status;

    const updatedLead = await prisma.lead.update({
      where: { id },
      data: { status },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: id,
        userId: session.user.id,
        type: "STATUS_CHANGED",
        title: `Status changed to ${status}`,
        description: `Changed from ${previousStatus} to ${status}`,
        metadata: JSON.stringify({ previousStatus, newStatus: status }),
      },
    });

    return NextResponse.json(updatedLead);
  } catch (error) {
    console.error("Error updating lead status:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
