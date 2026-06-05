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

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id } = params;
    const body = await request.json();
    const { assignedToId } = body;

    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    // Validate assignee exists if provided
    if (assignedToId) {
      const assignee = await prisma.user.findUnique({
        where: { id: assignedToId },
      });
      if (!assignee) {
        return NextResponse.json(
          { error: "Assignee not found" },
          { status: 404 }
        );
      }
    }

    const updatedLead = await prisma.lead.update({
      where: { id },
      data: { assignedToId: assignedToId || null },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: id,
        userId: session.user.id,
        type: "STATUS_CHANGED",
        title: assignedToId
          ? `Lead assigned to ${updatedLead.assignedTo?.name || "user"}`
          : "Lead unassigned",
        description: `${lead.firstName} ${lead.lastName} ${
          assignedToId ? `assigned to ${updatedLead.assignedTo?.name}` : "unassigned"
        }`,
      },
    });

    return NextResponse.json(updatedLead);
  } catch (error) {
    console.error("Error assigning lead:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
