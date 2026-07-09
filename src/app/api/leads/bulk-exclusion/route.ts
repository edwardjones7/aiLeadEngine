import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const bodySchema = z.object({
  ids: z.array(z.string()).min(1).max(1000),
  exclusion: z.enum(["DO_NOT_SEARCH", "WRONG_ICP"]).nullable(),
});

/**
 * POST /api/leads/bulk-exclusion
 * Flag many leads at once: DO_NOT_SEARCH (keep, never re-pull),
 * WRONG_ICP (junk list, never re-pull), or null to clear.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await prisma.lead.updateMany({
      where: { id: { in: parsed.data.ids } },
      data: { searchExclusion: parsed.data.exclusion },
    });

    return NextResponse.json({ updated: result.count });
  } catch (error) {
    console.error("Bulk exclusion error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
