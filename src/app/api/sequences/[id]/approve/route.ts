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

    if (sequence.status !== "DRAFT") {
      return NextResponse.json(
        { error: "Only draft sequences can be approved" },
        { status: 400 }
      );
    }

    const updatedSequence = await prisma.sequence.update({
      where: { id },
      data: { status: "APPROVED" },
      include: {
        steps: { orderBy: { stepNumber: "asc" } },
        lead: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            companyName: true,
          },
        },
      },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: sequence.leadId,
        userId: session.user.id,
        type: "SEQUENCE_APPROVED",
        title: "Sequence approved",
        description: `Sequence for ${sequence.lead.firstName} ${sequence.lead.lastName} approved`,
        metadata: JSON.stringify({ sequenceId: id }),
      },
    });

    return NextResponse.json(updatedSequence);
  } catch (error) {
    console.error("Error approving sequence:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
