import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/leads/ids — Return all lead IDs matching the given filters.
 * Used by the "Select all X leads" feature to select beyond the current page.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const status = params.get("status");
  const search = params.get("search");
  const source = params.get("source");
  const timing = params.get("timing");
  const batch = params.get("batch");

  const where: Record<string, unknown> = {};
  if (session.user.role === "MEMBER") {
    where.assignedToId = session.user.id;
  }
  if (status) {
    const statuses = status.split(",").map((s) => s.trim());
    where.status = statuses.length > 1 ? { in: statuses } : statuses[0];
  }
  if (source) where.source = source;
  if (timing) where.timingScore = timing;
  if (batch) where.batchId = batch;
  if (search) {
    where.OR = [
      { firstName: { contains: search, mode: "insensitive" } },
      { lastName: { contains: search, mode: "insensitive" } },
      { companyName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { title: { contains: search, mode: "insensitive" } },
    ];
  }

  const limitParam = params.get("limit");
  const take = limitParam ? Math.min(parseInt(limitParam, 10) || 500, 2000) : undefined;

  const leads = await prisma.lead.findMany({
    where,
    select: { id: true },
    orderBy: { createdAt: "desc" },
    ...(take ? { take } : {}),
  });

  return NextResponse.json({ ids: leads.map((l) => l.id) });
}
