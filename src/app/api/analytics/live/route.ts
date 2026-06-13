import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getLiveVisitors } from "@/lib/analytics";

export const dynamic = "force-dynamic";

/**
 * GET /api/analytics/live
 * Current live visitors (sessions active in the last ~30s). Polled by the
 * Web Analytics dashboard. Admin-only (mirrors /api/admin/analytics auth).
 */
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const live = await getLiveVisitors(30);
  return NextResponse.json(live);
}
