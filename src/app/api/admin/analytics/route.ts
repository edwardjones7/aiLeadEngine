import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");

    const where: Record<string, unknown> = {};

    if (startDate || endDate) {
      where.date = {};
      if (startDate) {
        (where.date as Record<string, Date>).gte = new Date(startDate);
      }
      if (endDate) {
        (where.date as Record<string, Date>).lte = new Date(endDate);
      }
    }

    const dailyMetrics = await prisma.dailyMetrics.findMany({
      where,
      orderBy: { date: "asc" },
    });

    // Calculate aggregated totals
    const totals = dailyMetrics.reduce(
      (acc, day) => ({
        leadsDiscovered: acc.leadsDiscovered + day.leadsDiscovered,
        leadsQualified: acc.leadsQualified + day.leadsQualified,
        leadsEnriched: acc.leadsEnriched + day.leadsEnriched,
        sequencesCreated: acc.sequencesCreated + day.sequencesCreated,
        sequencesDeployed: acc.sequencesDeployed + day.sequencesDeployed,
        emailsSent: acc.emailsSent + day.emailsSent,
        emailsOpened: acc.emailsOpened + day.emailsOpened,
        emailsReplied: acc.emailsReplied + day.emailsReplied,
        emailsBounced: acc.emailsBounced + day.emailsBounced,
        meetingsBooked: acc.meetingsBooked + day.meetingsBooked,
        apolloCreditsUsed: acc.apolloCreditsUsed + day.apolloCreditsUsed,
        claudeTokensUsed: acc.claudeTokensUsed + day.claudeTokensUsed,
        searchQueriesUsed: acc.searchQueriesUsed + day.searchQueriesUsed,
        apifyActorRuns: acc.apifyActorRuns + day.apifyActorRuns,
        apifyComputeUnits: acc.apifyComputeUnits + day.apifyComputeUnits,
        apifyCostCents: acc.apifyCostCents + day.apifyCostCents,
        estimatedCostCents: acc.estimatedCostCents + day.estimatedCostCents,
      }),
      {
        leadsDiscovered: 0,
        leadsQualified: 0,
        leadsEnriched: 0,
        sequencesCreated: 0,
        sequencesDeployed: 0,
        emailsSent: 0,
        emailsOpened: 0,
        emailsReplied: 0,
        emailsBounced: 0,
        meetingsBooked: 0,
        apolloCreditsUsed: 0,
        claudeTokensUsed: 0,
        searchQueriesUsed: 0,
        apifyActorRuns: 0,
        apifyComputeUnits: 0,
        apifyCostCents: 0,
        estimatedCostCents: 0,
      }
    );

    // Calculate rates
    const openRate =
      totals.emailsSent > 0
        ? (totals.emailsOpened / totals.emailsSent) * 100
        : 0;
    const replyRate =
      totals.emailsSent > 0
        ? (totals.emailsReplied / totals.emailsSent) * 100
        : 0;
    const bounceRate =
      totals.emailsSent > 0
        ? (totals.emailsBounced / totals.emailsSent) * 100
        : 0;
    const qualificationRate =
      totals.leadsDiscovered > 0
        ? (totals.leadsQualified / totals.leadsDiscovered) * 100
        : 0;

    // Calculate average ICP score
    const scoresWithValues = dailyMetrics.filter(
      (d) => d.avgIcpScore !== null
    );
    const avgIcpScore =
      scoresWithValues.length > 0
        ? scoresWithValues.reduce((sum, d) => sum + (d.avgIcpScore || 0), 0) /
          scoresWithValues.length
        : null;

    return NextResponse.json({
      daily: dailyMetrics,
      totals,
      rates: {
        openRate: Math.round(openRate * 100) / 100,
        replyRate: Math.round(replyRate * 100) / 100,
        bounceRate: Math.round(bounceRate * 100) / 100,
        qualificationRate: Math.round(qualificationRate * 100) / 100,
      },
      avgIcpScore: avgIcpScore ? Math.round(avgIcpScore * 100) / 100 : null,
      daysCount: dailyMetrics.length,
    });
  } catch (error) {
    console.error("Error fetching analytics:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
