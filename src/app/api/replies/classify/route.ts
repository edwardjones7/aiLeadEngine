import { auth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { classifyAndUpdateLead } from "@/lib/services/reply-classifier";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const classifySchema = z.object({
  leadId: z.string().min(1),
  replyText: z.string().min(1),
  originalSubject: z.string().optional().default("Outreach Email"),
});

/**
 * POST /api/replies/classify — Classify an email reply using AI
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = classifySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { leadId, replyText, originalSubject } = parsed.data;

    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      select: { id: true, assignedToId: true },
    });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }
    if (session.user.role === "MEMBER" && lead.assignedToId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const classification = await classifyAndUpdateLead(
      leadId,
      replyText,
      originalSubject
    );

    return NextResponse.json({
      success: true,
      classification,
    });
  } catch (error) {
    console.error("Error classifying reply:", error);
    const message = error instanceof Error ? error.message : "Classification failed";
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
