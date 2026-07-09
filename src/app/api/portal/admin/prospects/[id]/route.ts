import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeProspect } from "@/lib/prospects";
import { verifyPortalSecret } from "@/lib/portal-api";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/portal/admin/prospects/:id
 * Body: { hidden: boolean } — revoke or restore a row in the rep's portal
 * view. The row itself (and the rep assignment) is untouched, so the admin
 * keeps the record and the rep's logged activity.
 * Auth: Bearer <PORTAL_API_SECRET>.
 */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    if (!(await verifyPortalSecret(request))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (typeof body?.hidden !== "boolean") {
      return NextResponse.json(
        { error: "Body must include { hidden: boolean }" },
        { status: 400 }
      );
    }

    const existing = await prisma.prospect.findUnique({
      where: { id: params.id },
      select: { id: true, repId: true },
    });
    if (!existing || !existing.repId) {
      return NextResponse.json(
        { error: "Row not found or not assigned to a rep" },
        { status: 404 }
      );
    }

    const updated = await prisma.prospect.update({
      where: { id: params.id },
      data: { hiddenFromRep: body.hidden },
    });

    return NextResponse.json(serializeProspect(updated));
  } catch (error) {
    console.error("Portal admin prospect update error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
