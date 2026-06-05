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

    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    // MEMBER can only dismiss assigned leads
    if (session.user.role === "MEMBER" && lead.assignedToId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Update lead status back to NURTURE (dismissed reply)
    const updatedLead = await prisma.lead.update({
      where: { id },
      data: { status: "NURTURE" },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: id,
        userId: session.user.id,
        type: "STATUS_CHANGED",
        title: "Reply dismissed",
        description: `Reply from ${lead.firstName} ${lead.lastName} dismissed and moved to nurture`,
      },
    });

    return NextResponse.json(updatedLead);
  } catch (error) {
    console.error("Error dismissing reply:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
