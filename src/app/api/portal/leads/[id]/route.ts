import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPortalSecret, findActiveRep } from "@/lib/portal-api";

export const dynamic = "force-dynamic";

function parseArray(json: string | null): unknown[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * GET /api/portal/leads/:id?email=<rep portal email>
 * The full read-only lead brief for the rep's portal lead view. A rep can
 * only fetch leads that sit on their own outreach sheet.
 * Auth: Bearer <PORTAL_API_SECRET>.
 */
export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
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

    // Ownership: the lead must be linked to one of this rep's VISIBLE rows
    const owned = await prisma.prospect.findFirst({
      where: { repId: rep.id, leadId: params.id, hiddenFromRep: false },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    const lead = await prisma.lead.findUnique({ where: { id: params.id } });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    return NextResponse.json({
      lead: {
        id: lead.id,
        firstName: lead.firstName,
        lastName: lead.lastName,
        title: lead.title,
        seniority: lead.seniority,
        email: lead.email,
        emailVerified: lead.emailVerified,
        phone: lead.phone,
        linkedinUrl: lead.linkedinUrl,
        companyName: lead.companyName,
        companyDomain: lead.companyDomain,
        companySize: lead.companySize,
        industry: lead.industry,
        companyLocation: lead.companyLocation,
        companyDescription: lead.companyDescription,
        icpScore: lead.icpScore,
        icpScoreReasoning: lead.icpScoreReasoning,
        timingScore: lead.timingScore,
        status: lead.status,
        tier: lead.tier,
        companyBrief: lead.companyBrief,
        contactBrief: lead.contactBrief,
        competitiveIntel: lead.competitiveIntel,
        recommendedAngle: lead.recommendedAngle,
        notes: lead.notes,
        painSignals: parseArray(lead.painSignals),
        techStack: parseArray(lead.techStack),
        triggerEvents: parseArray(lead.triggerEvents),
        recentNews: parseArray(lead.recentNews),
        socialActivity: parseArray(lead.socialActivity),
        enrichedAt: lead.enrichedAt,
      },
    });
  } catch (error) {
    console.error("Portal lead detail error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
