import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(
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
        steps: {
          orderBy: { stepNumber: "asc" },
        },
        lead: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            companyName: true,
            title: true,
            companyDomain: true,
            industry: true,
            icpScore: true,
            timingScore: true,
            status: true,
          },
        },
        user: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (!sequence) {
      return NextResponse.json({ error: "Sequence not found" }, { status: 404 });
    }

    // MEMBER can only see their sequences
    if (session.user.role === "MEMBER" && sequence.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    return NextResponse.json(sequence);
  } catch (error) {
    console.error("Error fetching sequence:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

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

    const existingSequence = await prisma.sequence.findUnique({ where: { id } });
    if (!existingSequence) {
      return NextResponse.json({ error: "Sequence not found" }, { status: 404 });
    }

    // MEMBER can only update their sequences
    if (session.user.role === "MEMBER" && existingSequence.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const { status, messagingFramework } = body;

    const updateData: Record<string, unknown> = {};
    if (status) updateData.status = status;
    if (messagingFramework !== undefined) updateData.messagingFramework = messagingFramework;

    const sequence = await prisma.sequence.update({
      where: { id },
      data: updateData,
      include: {
        steps: { orderBy: { stepNumber: "asc" } },
        lead: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            companyName: true,
          },
        },
      },
    });

    return NextResponse.json(sequence);
  } catch (error) {
    console.error("Error updating sequence:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
