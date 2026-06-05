// ============================================================
// Cost Tracking Service
// Tracks API usage (Claude tokens, Apollo credits, Serper queries)
// and stores daily aggregates in DailyMetrics via atomic upserts.
// ============================================================

import { prisma } from "@/lib/prisma";

// ============================================================
// Types
// ============================================================

export interface UsageEvent {
  apolloCredits?: number;
  serperQueries?: number;
  apifyActorRuns?: number;
  apifyComputeUnits?: number;
  apifyCostCents?: number;
  claudeInputTokens?: number;
  claudeOutputTokens?: number;
  estimatedCostCents?: number;
}

// ============================================================
// Pricing Constants
// ============================================================

const CLAUDE_PRICING: Record<string, { inputPer1M: number; outputPer1M: number }> = {
  // Prices in cents per 1M tokens
  "claude-sonnet-4-20250514": { inputPer1M: 300, outputPer1M: 1500 },
  "claude-3-5-sonnet-20241022": { inputPer1M: 300, outputPer1M: 1500 },
  "claude-3-5-haiku-20241022": { inputPer1M: 25, outputPer1M: 125 },
  "claude-3-haiku-20240307": { inputPer1M: 25, outputPer1M: 125 },
};

const DEFAULT_CLAUDE_PRICING = { inputPer1M: 300, outputPer1M: 1500 }; // Sonnet default
const APOLLO_CREDIT_CENTS = 3; // ~$0.03 per credit
const SERPER_QUERY_CENTS = 1;  // ~$0.01 per query

// ============================================================
// Cost Estimation
// ============================================================

/**
 * Estimate the cost in cents for a usage event.
 * Returns integer cents (rounded up).
 */
export function estimateCostCents(event: UsageEvent, model?: string): number {
  let totalCents = 0;

  // Claude token costs
  if (event.claudeInputTokens || event.claudeOutputTokens) {
    const pricing = (model && CLAUDE_PRICING[model]) || DEFAULT_CLAUDE_PRICING;
    const inputCost = ((event.claudeInputTokens || 0) / 1_000_000) * pricing.inputPer1M;
    const outputCost = ((event.claudeOutputTokens || 0) / 1_000_000) * pricing.outputPer1M;
    totalCents += inputCost + outputCost;
  }

  // Apollo credit costs
  if (event.apolloCredits) {
    totalCents += event.apolloCredits * APOLLO_CREDIT_CENTS;
  }

  // Serper query costs
  if (event.serperQueries) {
    totalCents += event.serperQueries * SERPER_QUERY_CENTS;
  }

  // Apify costs (already billed by Apify as currency)
  if (event.apifyCostCents) {
    totalCents += event.apifyCostCents;
  }

  return Math.ceil(totalCents);
}

// ============================================================
// Usage Tracking
// ============================================================

/**
 * Track API usage by upserting today's DailyMetrics record.
 * Uses atomic increments so concurrent calls don't lose data.
 * Fire-and-forget: errors are logged but never thrown.
 */
export async function trackUsage(event: UsageEvent): Promise<void> {
  try {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const claudeTotal = (event.claudeInputTokens || 0) + (event.claudeOutputTokens || 0);

    await prisma.dailyMetrics.upsert({
      where: { date: today },
      create: {
        date: today,
        apolloCreditsUsed: event.apolloCredits || 0,
        searchQueriesUsed: event.serperQueries || 0,
        apifyActorRuns: event.apifyActorRuns || 0,
        apifyComputeUnits: event.apifyComputeUnits || 0,
        apifyCostCents: event.apifyCostCents || 0,
        claudeTokensUsed: claudeTotal,
        claudeInputTokens: event.claudeInputTokens || 0,
        claudeOutputTokens: event.claudeOutputTokens || 0,
        estimatedCostCents: event.estimatedCostCents || 0,
      },
      update: {
        ...(event.apolloCredits
          ? { apolloCreditsUsed: { increment: event.apolloCredits } }
          : {}),
        ...(event.serperQueries
          ? { searchQueriesUsed: { increment: event.serperQueries } }
          : {}),
        ...(event.apifyActorRuns
          ? { apifyActorRuns: { increment: event.apifyActorRuns } }
          : {}),
        ...(event.apifyComputeUnits
          ? { apifyComputeUnits: { increment: event.apifyComputeUnits } }
          : {}),
        ...(event.apifyCostCents
          ? { apifyCostCents: { increment: event.apifyCostCents } }
          : {}),
        ...(claudeTotal > 0
          ? { claudeTokensUsed: { increment: claudeTotal } }
          : {}),
        ...(event.claudeInputTokens
          ? { claudeInputTokens: { increment: event.claudeInputTokens } }
          : {}),
        ...(event.claudeOutputTokens
          ? { claudeOutputTokens: { increment: event.claudeOutputTokens } }
          : {}),
        ...(event.estimatedCostCents
          ? { estimatedCostCents: { increment: event.estimatedCostCents } }
          : {}),
      },
    });
  } catch (error) {
    // Never let tracking failures break the main operation
    console.error("Cost tracking error:", error);
  }
}

// ============================================================
// Cost Accumulator (for pipeline-level summaries)
// ============================================================

/**
 * Accumulates usage across multiple API calls within a pipeline run.
 * Each `track()` call both updates the running total AND fires
 * a `trackUsage()` to persist to DailyMetrics.
 */
export class CostAccumulator {
  private totals: Required<UsageEvent> = {
    apolloCredits: 0,
    serperQueries: 0,
    apifyActorRuns: 0,
    apifyComputeUnits: 0,
    apifyCostCents: 0,
    claudeInputTokens: 0,
    claudeOutputTokens: 0,
    estimatedCostCents: 0,
  };

  /**
   * Track a usage event: adds to running total and persists to DB.
   */
  track(event: UsageEvent): void {
    this.totals.apolloCredits += event.apolloCredits || 0;
    this.totals.serperQueries += event.serperQueries || 0;
    this.totals.apifyActorRuns += event.apifyActorRuns || 0;
    this.totals.apifyComputeUnits += event.apifyComputeUnits || 0;
    this.totals.apifyCostCents += event.apifyCostCents || 0;
    this.totals.claudeInputTokens += event.claudeInputTokens || 0;
    this.totals.claudeOutputTokens += event.claudeOutputTokens || 0;
    this.totals.estimatedCostCents += event.estimatedCostCents || 0;

    // Fire and forget — persist to DailyMetrics
    void trackUsage(event);
  }

  /**
   * Get the accumulated totals for display/logging.
   */
  getSummary(): {
    totalCostCents: number;
    totalCostFormatted: string;
    breakdown: Required<UsageEvent>;
  } {
    return {
      totalCostCents: this.totals.estimatedCostCents,
      totalCostFormatted: `$${(this.totals.estimatedCostCents / 100).toFixed(2)}`,
      breakdown: { ...this.totals },
    };
  }
}
