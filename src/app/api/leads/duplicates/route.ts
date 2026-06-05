import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { findDuplicates, mergeDuplicates } from "@/lib/services/deduplication";

// ============================================================
// GET /api/leads/duplicates — Find duplicate lead groups
// ============================================================

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const groups = await findDuplicates();

    return NextResponse.json({
      groups,
      totalGroups: groups.length,
      totalDuplicates: groups.reduce((sum, g) => sum + g.leads.length, 0),
    });
  } catch (error) {
    console.error("Error finding duplicates:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}

// ============================================================
// POST /api/leads/duplicates — Merge duplicate leads (ADMIN only)
// ============================================================

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));

    const { keepId, mergeIds } = body as {
      keepId?: string;
      mergeIds?: string[];
    };

    if (!keepId || typeof keepId !== "string") {
      return NextResponse.json(
        { error: "keepId is required and must be a string" },
        { status: 400 }
      );
    }

    if (
      !mergeIds ||
      !Array.isArray(mergeIds) ||
      mergeIds.length === 0 ||
      !mergeIds.every((id) => typeof id === "string")
    ) {
      return NextResponse.json(
        { error: "mergeIds is required and must be a non-empty array of strings" },
        { status: 400 }
      );
    }

    await mergeDuplicates(keepId, mergeIds);

    return NextResponse.json({
      success: true,
      message: `Merged ${mergeIds.length} duplicate lead${mergeIds.length > 1 ? "s" : ""} into ${keepId}`,
      keepId,
      mergedCount: mergeIds.length,
    });
  } catch (error) {
    console.error("Error merging duplicates:", error);

    const message = error instanceof Error ? error.message : "Internal server error";
    const status = message.includes("not found") ? 404 : 500;

    return NextResponse.json({ error: message }, { status });
  }
}
