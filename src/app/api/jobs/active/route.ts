import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * GET /api/jobs/active — Returns all RUNNING/QUEUED background jobs
 * with parsed progress. Used by dashboard for real-time progress bars.
 */
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const jobs = await prisma.backgroundJob.findMany({
      where: { status: { in: ["RUNNING", "QUEUED"] } },
      orderBy: { createdAt: "desc" },
    });

    const safeParse = (value: string | null) => {
      if (!value) return null;
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    };

    const parsed = jobs.map((job) => ({
      id: job.id,
      type: job.type,
      status: job.status,
      progress: safeParse(job.result),
      error: job.error,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
    }));

    return NextResponse.json({ jobs: parsed });
  } catch (error) {
    console.error("Error fetching active jobs:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
