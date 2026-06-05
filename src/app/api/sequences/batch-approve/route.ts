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
        { error: `Maximum ${MAX_BULK_OPERATIONS} sequences can be approved at once` },
        { status: 400 }
      );
    }

    // Verify all sequences exist and are in DRAFT status
    const sequences = await prisma.sequence.findMany({
      where: {
        id: { in: ids },
        status: "DRAFT",
        ...(session.user.role === "MEMBER"
          ? { userId: session.user.id }
          : {}),
      },
      include: {
        lead: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });

    if (sequences.length === 0) {
      return NextResponse.json(
        { error: "No draft sequences found with the provided IDs" },
        { status: 400 }
      );
    }

    // Approve all sequences
    await prisma.sequence.updateMany({
      where: {
        id: { in: sequences.map((s) => s.id) },
      },
      data: { status: "APPROVED" },
    });

    // Create activity logs
    await Promise.all(
      sequences.map((seq) =>
        prisma.activity.create({
          data: {
            leadId: seq.leadId,
            userId: session.user.id,
            type: "SEQUENCE_APPROVED",
            title: "Sequence approved (batch)",
            description: `Sequence for ${seq.lead.firstName} ${seq.lead.lastName} approved`,
            metadata: JSON.stringify({ sequenceId: seq.id, batch: true }),
          },
        })
      )
    );

    return NextResponse.json({
      approved: sequences.length,
      skipped: ids.length - sequences.length,
    });
  } catch (error) {
    console.error("Error batch approving sequences:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
