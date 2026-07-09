import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeProspect } from "@/lib/prospects";
import { verifyPortalSecret } from "@/lib/portal-api";

export const dynamic = "force-dynamic";

/**
 * GET /api/portal/admin/prospects
 * Every rep-assigned sheet row, with rep info and visibility — powers the
 * portal admin's team-outreach overview. The portal gates this page to its
 * admin; this route trusts the shared secret like the rest of /api/portal.
 * Auth: Bearer <PORTAL_API_SECRET>.
 */
export async function GET(request: Request) {
  try {
    if (!(await verifyPortalSecret(request))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const prospects = await prisma.prospect.findMany({
      where: { repId: { not: null } },
      include: { rep: { select: { id: true, name: true, email: true } } },
      orderBy: [{ repId: "asc" }, { sortOrder: "asc" }],
    });

    return NextResponse.json({
      prospects: prospects.map((p) => ({
        ...serializeProspect(p),
        rep: p.rep,
      })),
    });
  } catch (error) {
    console.error("Portal admin prospects error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
