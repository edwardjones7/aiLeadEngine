import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/constants";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
    const limit = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, parseInt(searchParams.get("limit") || String(DEFAULT_PAGE_SIZE)))
    );

    const where: Record<string, unknown> = {
      status: "REPLIED",
    };

    // For MEMBER role, only show assigned leads
    if (session.user.role === "MEMBER") {
      where.assignedToId = session.user.id;
    }

    const [leads, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          assignedTo: {
            select: { id: true, name: true, email: true },
          },
          sequences: {
            orderBy: { createdAt: "desc" },
            take: 1,
            include: {
              steps: {
                where: {
                  repliedAt: { not: null },
                },
                orderBy: { repliedAt: "desc" },
                take: 1,
              },
            },
          },
          activities: {
            where: {
              type: { in: ["EMAIL_REPLIED"] },
            },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      }),
      prisma.lead.count({ where }),
    ]);

    return NextResponse.json({
      replies: leads,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error("Error listing replies:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
