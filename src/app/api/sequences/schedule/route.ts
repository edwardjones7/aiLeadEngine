import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { z } from "zod";

const scheduleSchema = z.object({
  sequenceIds: z.array(z.string()).min(1).max(50),
  scheduledFor: z.string().datetime(),
});

/**
 * POST /api/sequences/schedule — Schedule sequences for future deployment
 */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = scheduleSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { sequenceIds, scheduledFor } = parsed.data;
    const scheduleDate = new Date(scheduledFor);

    if (scheduleDate <= new Date()) {
      return NextResponse.json(
        { error: "Scheduled time must be in the future" },
        { status: 400 }
      );
    }

    // Only schedule APPROVED or DRAFT sequences
    const sequences = await prisma.sequence.findMany({
      where: {
        id: { in: sequenceIds },
        status: { in: ["APPROVED", "DRAFT"] },
      },
    });

    if (sequences.length === 0) {
      return NextResponse.json(
        { error: "No eligible sequences found. Sequences must be in APPROVED or DRAFT status." },
        { status: 400 }
      );
    }

    // Update sequences with scheduled time
    await prisma.sequence.updateMany({
      where: { id: { in: sequences.map((s) => s.id) } },
      data: {
        scheduledFor: scheduleDate,
        status: "APPROVED", // Ensure they're approved for deployment
      },
    });

    return NextResponse.json({
      success: true,
      scheduled: sequences.length,
      scheduledFor: scheduleDate.toISOString(),
    });
  } catch (error) {
    console.error("Error scheduling sequences:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * GET /api/sequences/schedule — Get sequences pending scheduled deployment
 */
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const scheduled = await prisma.sequence.findMany({
    where: {
      scheduledFor: { not: null },
      status: "APPROVED",
      deployedAt: null,
    },
    include: {
      lead: {
        select: { firstName: true, lastName: true, companyName: true, email: true },
      },
    },
    orderBy: { scheduledFor: "asc" },
  });

  return NextResponse.json({ sequences: scheduled });
}
