import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { icpDefinitionSchema } from "@/lib/validations";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const icpDefinitions = await prisma.icpDefinition.findMany({
      orderBy: { createdAt: "desc" },
    });

    // Parse JSON string fields for the response
    const parsed = icpDefinitions.map((icp) => ({
      ...icp,
      targetTitles: JSON.parse(icp.targetTitles),
      targetSeniority: JSON.parse(icp.targetSeniority),
      targetIndustries: JSON.parse(icp.targetIndustries),
      targetLocations: icp.targetLocations ? JSON.parse(icp.targetLocations) : [],
      apolloSearchParams: icp.apolloSearchParams ? JSON.parse(icp.apolloSearchParams) : null,
    }));

    return NextResponse.json(parsed);
  } catch (error) {
    console.error("Error listing ICP definitions:", error);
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
    const parsed = icpDefinitionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const icpDefinition = await prisma.icpDefinition.create({
      data: {
        name: data.name,
        isActive: data.isActive,
        targetTitles: JSON.stringify(data.targetTitles),
        targetSeniority: JSON.stringify(data.targetSeniority),
        companySizeMin: data.companySizeMin || null,
        companySizeMax: data.companySizeMax || null,
        targetIndustries: JSON.stringify(data.targetIndustries),
        targetLocations: data.targetLocations ? JSON.stringify(data.targetLocations) : null,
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

    return NextResponse.json(icpDefinition, { status: 201 });
  } catch (error) {
    console.error("Error creating ICP definition:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
