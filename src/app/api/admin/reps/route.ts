import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// ============================================================
// Sales Reps (admin)
// ============================================================
// Reps are external salespeople who work their outreach sheet from
// portal.elenos.ai. The email here must match the email they use to
// log into the portal — that's how the portal API resolves their rows.

const repCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
});

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const reps = await prisma.salesRep.findMany({
      include: { _count: { select: { prospects: true } } },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(reps);
  } catch (error) {
    console.error("Error listing sales reps:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = repCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const existing = await prisma.salesRep.findUnique({
      where: { email: parsed.data.email },
    });
    if (existing) {
      return NextResponse.json(
        { error: "A rep with that email already exists" },
        { status: 409 }
      );
    }

    const rep = await prisma.salesRep.create({ data: parsed.data });
    return NextResponse.json(rep, { status: 201 });
  } catch (error) {
    console.error("Error creating sales rep:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
