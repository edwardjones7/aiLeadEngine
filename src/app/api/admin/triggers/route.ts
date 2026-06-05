import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { triggerConfigSchema } from "@/lib/validations";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const triggers = await prisma.triggerConfig.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: { events: true },
        },
      },
    });

    // Parse JSON string fields
    const parsed = triggers.map((trigger) => ({
      ...trigger,
      searchQueries: JSON.parse(trigger.searchQueries),
      keywords: JSON.parse(trigger.keywords),
    }));

    return NextResponse.json(parsed);
  } catch (error) {
    console.error("Error listing triggers:", error);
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

    const body = await request.json();
    const parsed = triggerConfigSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const trigger = await prisma.triggerConfig.create({
      data: {
        name: data.name,
        type: data.type,
        isActive: data.isActive,
        searchQueries: JSON.stringify(data.searchQueries),
        keywords: JSON.stringify(data.keywords),
        cronSchedule: data.cronSchedule,
        scoreBoost: data.scoreBoost,
        priority: data.priority,
      },
    });

    return NextResponse.json(trigger, { status: 201 });
  } catch (error) {
    console.error("Error creating trigger:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
