import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { prospectCreateSchema } from "@/lib/validations";
import { serializeProspect, toPrismaProspectData } from "@/lib/prospects";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = prospectCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.repId) {
      const rep = await prisma.salesRep.findUnique({
        where: { id: parsed.data.repId },
        select: { id: true },
      });
      if (!rep) {
        return NextResponse.json({ error: "Unknown rep" }, { status: 400 });
      }
    }

    const maxSort = await prisma.prospect.aggregate({
      _max: { sortOrder: true },
    });

    const { businessName, status, ...rest } = toPrismaProspectData(parsed.data);

    const prospect = await prisma.prospect.create({
      data: {
        businessName: (businessName as string | undefined) ?? "",
        status: (status as string | undefined) ?? "New",
        sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
        ...rest,
      },
    });

    return NextResponse.json(serializeProspect(prospect), { status: 201 });
  } catch (error) {
    console.error("Error creating prospect:", error);
    return NextResponse.json(
      { error: "Failed to create prospect" },
      { status: 500 }
    );
  }
}
