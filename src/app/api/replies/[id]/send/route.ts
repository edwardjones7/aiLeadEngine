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

    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    // MEMBER can only respond to assigned leads
    if (session.user.role === "MEMBER" && lead.assignedToId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const { body: responseBody } = body;

    if (!responseBody) {
      return NextResponse.json(
        { error: "Response body is required" },
        { status: 400 }
      );
    }

    // Create activity log for the sent response
    await prisma.activity.create({
      data: {
        leadId: id,
        userId: session.user.id,
        type: "EMAIL_SENT",
        title: "Reply sent",
        description: responseBody,
        metadata: JSON.stringify({
          replyTo: lead.email,
          sentBy: session.user.id,
        }),
      },
    });

    return NextResponse.json({ success: true, message: "Reply sent" });
  } catch (error) {
    console.error("Error sending reply:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
