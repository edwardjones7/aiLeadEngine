import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeProspect } from "@/lib/prospects";
import { verifyPortalSecret, findActiveRep } from "@/lib/portal-api";

export const dynamic = "force-dynamic";

/**
 * GET /api/portal/prospects?email=<rep portal email>
 * Server-to-server endpoint for portal.elenos.ai — returns the rep's
 * outreach sheet rows. Auth: Authorization: Bearer <PORTAL_API_SECRET>.
 */
export async function GET(request: Request) {
  try {
    if (!(await verifyPortalSecret(request))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const email = new URL(request.url).searchParams.get("email") || "";
    const rep = await findActiveRep(email);
    if (!rep) {
      return NextResponse.json(
        { error: "No active rep for that email" },
        { status: 404 }
      );
    }

    const prospects = await prisma.prospect.findMany({
      where: { repId: rep.id, hiddenFromRep: false },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });

    return NextResponse.json({
      rep: { id: rep.id, name: rep.name, email: rep.email },
      prospects: prospects.map(serializeProspect),
    });
  } catch (error) {
    console.error("Portal prospects list error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
