import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPortalSecret, findActiveRep } from "@/lib/portal-api";

export const dynamic = "force-dynamic";

/**
 * GET /api/portal/leads?email=<rep portal email>
 * Read-only summaries of the leads behind the rep's outreach sheet rows —
 * powers the portal's Leads tab. Auth: Bearer <PORTAL_API_SECRET>.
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
      where: { repId: rep.id, leadId: { not: null }, hiddenFromRep: false },
      select: { leadId: true },
    });
    const leadIds = Array.from(
      new Set(prospects.map((p) => p.leadId).filter((id): id is string => !!id))
    );

    const leads = await prisma.lead.findMany({
      where: { id: { in: leadIds } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        title: true,
        companyName: true,
        companyDomain: true,
        industry: true,
        companyLocation: true,
        email: true,
        phone: true,
        icpScore: true,
        timingScore: true,
        status: true,
        enrichedAt: true,
      },
      orderBy: { updatedAt: "desc" },
    });

    return NextResponse.json({ leads });
  } catch (error) {
    console.error("Portal leads list error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
