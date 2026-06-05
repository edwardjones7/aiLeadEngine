import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { triggerConfigSchema } from "@/lib/validations";

export async function PUT(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id } = params;

    const existing = await prisma.triggerConfig.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Trigger config not found" },
        { status: 404 }
      );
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

    const trigger = await prisma.triggerConfig.update({
      where: { id },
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

    return NextResponse.json(trigger);
  } catch (error) {
    console.error("Error updating trigger:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id } = params;

    const existing = await prisma.triggerConfig.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Trigger config not found" },
        { status: 404 }
      );
    }

    const trigger = await prisma.triggerConfig.update({
      where: { id },
      data: { isActive: false },
    });

    return NextResponse.json(trigger);
  } catch (error) {
    console.error("Error deactivating trigger:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
