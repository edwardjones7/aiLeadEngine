import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { icpDefinitionSchema } from "@/lib/validations";

export async function GET(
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

    const icpDefinition = await prisma.icpDefinition.findUnique({
      where: { id },
    });

    if (!icpDefinition) {
      return NextResponse.json(
        { error: "ICP definition not found" },
        { status: 404 }
      );
    }

    // Parse JSON string fields
    const parsed = {
      ...icpDefinition,
      targetTitles: JSON.parse(icpDefinition.targetTitles),
      targetSeniority: JSON.parse(icpDefinition.targetSeniority),
      targetIndustries: JSON.parse(icpDefinition.targetIndustries),
      targetLocations: icpDefinition.targetLocations
        ? JSON.parse(icpDefinition.targetLocations)
        : [],
      apolloSearchParams: icpDefinition.apolloSearchParams
        ? JSON.parse(icpDefinition.apolloSearchParams)
        : null,
    };

    return NextResponse.json(parsed);
  } catch (error) {
    console.error("Error fetching ICP definition:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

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

    const existing = await prisma.icpDefinition.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "ICP definition not found" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = icpDefinitionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const icpDefinition = await prisma.icpDefinition.update({
      where: { id },
      data: {
        name: data.name,
        isActive: data.isActive,
        targetTitles: JSON.stringify(data.targetTitles),
        targetSeniority: JSON.stringify(data.targetSeniority),
        companySizeMin: data.companySizeMin || null,
        companySizeMax: data.companySizeMax || null,
        targetIndustries: JSON.stringify(data.targetIndustries),
        targetLocations: data.targetLocations
          ? JSON.stringify(data.targetLocations)
          : null,
        richDescription: data.richDescription,
        painPoints: data.painPoints,
        buyingTriggers: data.buyingTriggers,
        disqualifiers: data.disqualifiers,
        apolloSearchParams: data.apolloSearchParams
          ? JSON.stringify(data.apolloSearchParams)
          : null,
        scoreThreshold: data.scoreThreshold,
      },
    });

    return NextResponse.json(icpDefinition);
  } catch (error) {
    console.error("Error updating ICP definition:", error);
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

    const existing = await prisma.icpDefinition.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "ICP definition not found" },
        { status: 404 }
      );
    }

    const icpDefinition = await prisma.icpDefinition.update({
      where: { id },
      data: { isActive: false },
    });

    return NextResponse.json(icpDefinition);
  } catch (error) {
    console.error("Error deactivating ICP definition:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
