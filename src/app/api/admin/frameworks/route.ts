import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { frameworkSchema } from "@/lib/validations";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const frameworks = await prisma.messagingFramework.findMany({
      orderBy: { createdAt: "desc" },
    });

    // Parse JSON string fields
    const parsed = frameworks.map((fw) => ({
      ...fw,
      templateStructure: JSON.parse(fw.templateStructure),
    }));

    return NextResponse.json(parsed);
  } catch (error) {
    console.error("Error listing frameworks:", error);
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
    const parsed = frameworkSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const framework = await prisma.messagingFramework.create({
      data: {
        name: data.name,
        description: data.description || null,
        category: data.category,
        templateStructure: JSON.stringify(data.templateStructure),
        exampleOutput: data.exampleOutput || null,
        isActive: data.isActive,
      },
    });

    return NextResponse.json(framework, { status: 201 });
  } catch (error) {
    console.error("Error creating framework:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
