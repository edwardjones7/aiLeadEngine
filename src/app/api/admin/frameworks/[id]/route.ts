import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { frameworkSchema } from "@/lib/validations";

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

    const existing = await prisma.messagingFramework.findUnique({
      where: { id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Framework not found" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = frameworkSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const framework = await prisma.messagingFramework.update({
      where: { id },
      data: {
        name: data.name,
        description: data.description || null,
        category: data.category,
        templateStructure: JSON.stringify(data.templateStructure),
        exampleOutput: data.exampleOutput || null,
        isActive: data.isActive,
      },
    });

    return NextResponse.json(framework);
  } catch (error) {
    console.error("Error updating framework:", error);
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

    const existing = await prisma.messagingFramework.findUnique({
      where: { id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Framework not found" },
        { status: 404 }
      );
    }

    const framework = await prisma.messagingFramework.update({
      where: { id },
      data: { isActive: false },
    });

    return NextResponse.json(framework);
  } catch (error) {
    console.error("Error deactivating framework:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
