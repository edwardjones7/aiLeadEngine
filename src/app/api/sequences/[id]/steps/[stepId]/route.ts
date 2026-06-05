import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function PUT(
  request: Request,
  { params }: { params: { id: string; stepId: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id, stepId } = params;

    // Verify sequence exists
    const sequence = await prisma.sequence.findUnique({ where: { id } });
    if (!sequence) {
      return NextResponse.json({ error: "Sequence not found" }, { status: 404 });
    }

    // MEMBER can only update their sequences
    if (session.user.role === "MEMBER" && sequence.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Verify step exists and belongs to this sequence
    const existingStep = await prisma.sequenceStep.findUnique({
      where: { id: stepId },
    });

    if (!existingStep || existingStep.sequenceId !== id) {
      return NextResponse.json({ error: "Step not found" }, { status: 404 });
    }

    const body = await request.json();
    const { subject, body: stepBody, delayDays } = body;

    const updateData: Record<string, unknown> = {};
    if (subject !== undefined) updateData.subject = subject;
    if (stepBody !== undefined) updateData.body = stepBody;
    if (delayDays !== undefined) updateData.delayDays = delayDays;

    const step = await prisma.sequenceStep.update({
      where: { id: stepId },
      data: updateData,
    });

    return NextResponse.json(step);
  } catch (error) {
    console.error("Error updating sequence step:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
