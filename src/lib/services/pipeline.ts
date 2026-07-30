// ============================================================
// Full SDR Pipeline Orchestrator
// Chains: ICP Discovery → Score → Enrich → Company Expand → Score → Enrich → Close CRM Sync
// Reuses all existing service functions from discovery.ts, apollo.ts, close.ts
// ============================================================

import { prisma } from "@/lib/prisma";
import {
  searchPeople,
  enrichPersonById,
  type ApolloPerson,
  type ApolloPersonSearchParams,
} from "./apollo";
import {
  mapIcpToApolloParams,
  deduplicateResults,
  createLeads,
  createLeadsFromApifyDatasetItems,
  enrichSingleLead,
  excludedBusinessReason,
  getSystemSetting,
  isGoogleMapsActor,
  buildGoogleMapsActorInput,
  isFacebookAdsActor,
  buildFacebookAdsActorInput,
} from "./discovery";
import { syncLeadToClose, loadCloseSyncConfig, type SyncResult } from "./close";
import { resolveCloseApiKey } from "./close-key";
import { parseApifyAgentIds, runApifyAgent } from "./apify";
import { discoverPlacesForIcp } from "./serper";
import type { EnrichmentFeatures } from "./enrichment-provider";

// ============================================================
// Concurrency Pool
// ============================================================

function parseConcurrency(
  rawValue: string | undefined,
  fallback: number,
  min = 1,
  max = 20
): number {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

function parseBooleanSetting(
  value: string | null | undefined,
  fallback: boolean
): boolean {
  if (value == null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return fallback;
  return ["1", "true", "yes", "on"].includes(normalized);
}

function parseApifyAgentReference(agentRef: string): {
  agentType: "ACTOR" | "TASK";
  agentId: string;
} {
  const normalized = agentRef.trim();
  const lower = normalized.toLowerCase();

  if (lower.startsWith("task:")) {
    return { agentType: "TASK", agentId: normalized.slice(5).trim() };
  }
  if (lower.startsWith("task/")) {
    return { agentType: "TASK", agentId: normalized.slice(5).trim() };
  }
  return { agentType: "ACTOR", agentId: normalized };
}

const CONCURRENCY = {
  apollo: parseConcurrency(process.env.PIPELINE_APOLLO_CONCURRENCY, 5),
  // Conservative defaults to stay under Anthropic Tier-1 rate limits
  // (30k input tokens/min). Raise via env once on a higher tier.
  scoring: parseConcurrency(process.env.PIPELINE_SCORING_CONCURRENCY, 4),
  enrichment: parseConcurrency(process.env.PIPELINE_ENRICH_CONCURRENCY, 2),
  crm: parseConcurrency(process.env.PIPELINE_CRM_CONCURRENCY, 3, 1, 10),
};

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<Array<{ status: "fulfilled"; value: R; index: number } | { status: "rejected"; reason: unknown; index: number }>> {
  const results: Array<{ status: "fulfilled"; value: R; index: number } | { status: "rejected"; reason: unknown; index: number }> = [];
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const i = nextIndex++;
      try {
        const value = await fn(items[i], i);
        results.push({ status: "fulfilled", value, index: i });
      } catch (reason) {
        results.push({ status: "rejected", reason, index: i });
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results.sort((a, b) => a.index - b.index);
}

// ============================================================
// Types
// ============================================================

export interface PipelineOptions {
  icpId?: string;
  maxLeads?: number;
  expandCompanies?: boolean;
  expandTopN?: number;
  syncToClose?: boolean;
  userId: string;
  jobId: string;
  enrichmentFeatures?: Partial<EnrichmentFeatures>;
  apifyDiscoveryEnabled?: boolean;
  apifyDiscoveryActorId?: string | null;
}

type PipelinePhase =
  | "SEARCHING"
  | "ENRICHING_APOLLO"
  | "DEDUPLICATING"
  | "CREATING_LEADS"
  | "SCORING"
  | "ENRICHING"
  | "EXPANDING"
  | "SCORING_EXPANDED"
  | "ENRICHING_EXPANDED"
  | "SYNCING_CRM"
  | "COMPLETE"
  | "FAILED";

interface LogEntry {
  ts: string;
  msg: string;
  type: "info" | "success" | "error" | "warn";
}

export interface PipelineProgress {
  phase: PipelinePhase;
  // Discovery counts
  searched: number;
  apolloEnriched: number;
  deduplicated: number;
  created: number;
  scored: number;
  qualified: number;
  enriched: number;
  // Expansion counts
  companiesExpanded: number;
  expandedPeopleFound: number;
  expandedCreated: number;
  expandedScored: number;
  expandedQualified: number;
  expandedEnriched: number;
  // Close CRM counts
  crmSynced: number;
  crmCreated: number;
  crmUpdated: number;
  // Meta
  errors: Array<{ leadId?: string; phase: string; message: string }>;
  logs: LogEntry[];
}

export interface PipelineResult {
  jobId: string;
  totalSearched: number;
  totalCreated: number;
  totalQualified: number;
  totalEnriched: number;
  totalExpanded: number;
  totalCrmSynced: number;
  errors: PipelineProgress["errors"];
  durationMs: number;
}

// ============================================================
// ICP Record Type (matches discovery.ts)
// ============================================================

interface IcpRecord {
  id: string;
  name: string;
  isActive: boolean;
  targetTitles: string;
  targetSeniority: string;
  companySizeMin: number | null;
  companySizeMax: number | null;
  targetIndustries: string;
  targetLocations: string | null;
  richDescription: string;
  painPoints: string;
  buyingTriggers: string;
  disqualifiers: string;
  apolloSearchParams: string | null;
  scoreThreshold: number;
}

// ============================================================
// Helpers
// ============================================================

function addLog(progress: PipelineProgress, msg: string, type: LogEntry["type"] = "info"): void {
  progress.logs.push({ ts: new Date().toISOString(), msg, type });
}

async function updateJobProgress(jobId: string, progress: PipelineProgress): Promise<void> {
  const isComplete = progress.phase === "COMPLETE";
  const isFailed = progress.phase === "FAILED";
  await prisma.backgroundJob.update({
    where: { id: jobId },
    data: {
      status: isComplete ? "COMPLETED" : isFailed ? "FAILED" : "RUNNING",
      result: JSON.stringify(progress),
      ...(isComplete || isFailed ? { completedAt: new Date() } : {}),
      ...(isFailed && progress.errors.length > 0
        ? { error: progress.errors[progress.errors.length - 1].message }
        : {}),
    },
  });
}

function safeParseArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ============================================================
// Scoring (inlined to avoid circular dep, mirrors discovery.ts)
// ============================================================

const ICP_SCORING_PROMPT = `You are a lead-qualification analyst for Elenos, a software studio that builds websites, lead systems, and AI operators for local service businesses (home & auto trades). Score a prospect business against the Ideal Customer Profile and explain why.

You must respond with ONLY a valid JSON object (no markdown, no explanation outside JSON) with this exact structure:
{
  "score": <number 0-100>,
  "reasoning": "<detailed explanation of the score>",
  "painSignals": ["<signal 1>", "<signal 2>"],
  "timing": {
    "score": "<hot|warm|nurture>",
    "reasoning": "<explanation of timing assessment>"
  }
}

Most leads come from Google Maps. Read the signals from the "Company Description" field, which may contain the Google rating, review count, website presence (or "Website: NONE"), business category, and location. A MISSING or weak website on an otherwise established, well-reviewed business is the single strongest buying signal — Elenos sells the website/system that fixes exactly that.

Weighted scoring rubric — award points per dimension, total 0-100:
- Pain signals (0-25): No website / "Website: NONE", template or outdated site, Facebook-only presence, strong reviews but weak web presence. More/clearer pain = higher.
- Vertical fit (0-20): Is the category a target trade? Best: electrical, HVAC, plumbing, roofing, auto repair/body/detailing. Good: landscaping, pest control, tree service, restoration, cleaning, pool, fencing, masonry, pressure washing, septic. OK: real estate, insurance, med spa, chiropractic, bookkeeping. Excluded (score 0): restaurants, cafes, bars, ecommerce, SaaS, coaches, marketing agencies, enterprise B2B.
- Business establishment (0-15): Review count and rating signal a real, established business. 30+ reviews and 4.5+ rating is ideal; very few reviews scores low.
- Site quality gap (0-15): How much room to improve their web presence? No site or a bad/template site = full points; a modern custom site = 0 (near-disqualifier).
- Geography (0-10): Target region NJ, PA, DE, MD, NY, CT, MA = full; nearby East Coast = partial; West Coast / Mountain West = 0.
- Buying intent (0-10): Running ads, recent rebrand, hiring/growth, new location, vendor change. "Running Meta ads (ACTIVE)" in the description is a strong signal — they already pay for traffic.
- Owner accessibility (0-5): A listed phone number (owner-operated, reachable by cold call) scores points.

Missing data scores ZERO, not partial credit. Location "Unknown" = 0 geography points. Unknown rating/review count = at most 5 establishment points. Never award benefit-of-the-doubt points for data you cannot see.

Identity check: a business that cannot be uniquely identified and contacted — no domain, no location, and no phone — is a disqualifier (score 0-15). A bare business name, especially a generic trade name, matches many unrelated businesses and cannot be verified or researched.

Qualification threshold: 65. Score at or above 65 = QUALIFIED.

Timing Scores:
- "hot": 80+, established business with a clear web gap and/or active buying signals — call now.
- "warm": 65-79, solid fit worth engaging.
- "nurture": below 65, weak fit, no web gap, or out of region.

Disqualifiers (modern custom site already in place, in-house marketing team, excluded category, West-Coast/Mountain-West market, business winding down) should result in a score of 0-15 with clear reasoning.`;

async function callClaudeApi(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userMessage: string,
  maxTokens: number = 4096
): Promise<{ text: string; usage: { input_tokens: number; output_tokens: number } }> {
  const { estimateCostCents, trackUsage } = await import("./cost-tracking");
  const body = JSON.stringify({
    model,
    max_tokens: maxTokens,
    system: systemPrompt,
    messages: [{ role: "user", content: userMessage }],
  });

  // Retry on 429 (rate limit) / 529 (overloaded) with backoff, honoring retry-after.
  const maxRetries = 5;
  let result: { content?: Array<{ text?: string }>; usage?: { input_tokens?: number; output_tokens?: number } };
  for (let attempt = 0; ; attempt++) {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body,
    });

    if (response.ok) {
      result = await response.json();
      break;
    }

    if ((response.status === 429 || response.status === 529) && attempt < maxRetries) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(3000 * 2 ** attempt, 30000);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    const errorText = await response.text();
    throw new Error(`Claude API error (${response.status}): ${errorText}`);
  }

  const text = result.content?.[0]?.text;
  if (!text) throw new Error("No text response from Claude");

  const usage = {
    input_tokens: result.usage?.input_tokens || 0,
    output_tokens: result.usage?.output_tokens || 0,
  };

  const costCents = estimateCostCents({
    claudeInputTokens: usage.input_tokens,
    claudeOutputTokens: usage.output_tokens,
  }, model);

  void trackUsage({
    claudeInputTokens: usage.input_tokens,
    claudeOutputTokens: usage.output_tokens,
    estimatedCostCents: costCents,
  });

  return { text, usage };
}

function parseJsonFromClaude<T>(text: string): T {
  const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const jsonString = jsonMatch ? jsonMatch[1].trim() : text.trim();
  return JSON.parse(jsonString) as T;
}

async function scoreLead(
  leadId: string,
  icp: IcpRecord,
  userId: string,
  anthropicApiKey: string,
  claudeModel: string
): Promise<boolean> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw new Error(`Lead ${leadId} not found`);

  // Zero-token gates — deterministic disqualifiers that skip the Claude call:
  // 1) categorically-excluded business (marketing/lead-gen/SaaS vendor,
  //    agency, food & drink), or
  // 2) no identity anchor (nothing to verify or contact).
  const exclusion = excludedBusinessReason({
    name: lead.companyName,
    domain: lead.companyDomain,
    category: lead.industry,
  });
  const hasIdentityAnchor = Boolean(
    lead.companyDomain || lead.companyLocation || lead.phone || lead.email || lead.linkedinUrl
  );
  const autoDisqualifyReason = exclusion
    ? `Auto-disqualified without scoring: ${exclusion}. Excluded verticals are not prospects — vendors like this sell to the same businesses Elenos targets.`
    : !hasIdentityAnchor
      ? "Auto-disqualified without scoring: no identity anchor (no website domain, location, phone, email, or LinkedIn). Geography, reviews, and site quality are unverifiable, and web research on the bare business name would match multiple unrelated businesses."
      : null;
  if (autoDisqualifyReason) {
    const reasoning = autoDisqualifyReason;
    await prisma.lead.update({
      where: { id: leadId },
      data: {
        icpScore: 0,
        icpScoreReasoning: reasoning,
        painSignals: JSON.stringify([]),
        timingScore: "nurture",
        timingReasoning: exclusion
          ? "Excluded category — never a fit."
          : "Unidentifiable business — nothing to verify or contact.",
        scoredAt: new Date(),
        status: "DISQUALIFIED",
      },
    });
    await prisma.activity.create({
      data: {
        leadId,
        userId,
        type: "LEAD_SCORED",
        title: "Lead scored: 0/100 (auto-disqualified)",
        description: `Disqualified — ${reasoning}`.slice(0, 500),
        metadata: JSON.stringify({
          icpScore: 0,
          timingScore: "nurture",
          status: "DISQUALIFIED",
          autoDisqualified: true,
          batch: true,
        }),
      },
    });
    return false;
  }

  await prisma.lead.update({
    where: { id: leadId },
    data: { status: "SCORING" },
  });

  try {
    const titles = safeParseArray(icp.targetTitles);
    const seniority = safeParseArray(icp.targetSeniority);
    const industries = safeParseArray(icp.targetIndustries);
    const locations = icp.targetLocations ? safeParseArray(icp.targetLocations) : [];

    const userMessage = `Score this lead against the ICP definition.

LEAD:
- Name: ${lead.firstName} ${lead.lastName}
- Title: ${lead.title || "Unknown"}
- Seniority: ${lead.seniority || "Unknown"}
- Company: ${lead.companyName}
- Domain: ${lead.companyDomain || "Unknown"}
- Company Size: ${lead.companySize || "Unknown"}
- Industry: ${lead.industry || "Unknown"}
- Location: ${lead.companyLocation || "Unknown"}
- Company Description: ${lead.companyDescription || "No description available"}
- LinkedIn: ${lead.linkedinUrl || "Not available"}

ICP DEFINITION: "${icp.name}"
- Description: ${icp.richDescription}
- Target Titles: ${titles.join(", ")}
- Target Seniority: ${seniority.join(", ")}
- Company Size Range: ${icp.companySizeMin || "Any"} - ${icp.companySizeMax || "Any"} employees
- Target Industries: ${industries.join(", ")}
- Target Locations: ${locations.join(", ") || "Any"}
- Pain Points: ${icp.painPoints}
- Buying Triggers: ${icp.buyingTriggers}
- Disqualifiers: ${icp.disqualifiers}`;

    const { text: responseText } = await callClaudeApi(
      anthropicApiKey,
      claudeModel,
      ICP_SCORING_PROMPT,
      userMessage,
      2048
    );

    const result = parseJsonFromClaude<{
      score: number;
      reasoning: string;
      painSignals: string[];
      timing: { score: string; reasoning: string };
    }>(responseText);

    const qualified = result.score >= icp.scoreThreshold;
    const newStatus = qualified ? "QUALIFIED" : "DISQUALIFIED";

    await prisma.lead.update({
      where: { id: leadId },
      data: {
        icpScore: result.score,
        icpScoreReasoning: result.reasoning,
        painSignals: JSON.stringify(result.painSignals),
        timingScore: result.timing.score,
        timingReasoning: result.timing.reasoning,
        scoredAt: new Date(),
        status: newStatus,
      },
    });

    await prisma.activity.create({
      data: {
        leadId,
        userId,
        type: "LEAD_SCORED",
        title: `Lead scored: ${result.score}/100`,
        description: `${qualified ? "Qualified" : "Disqualified"} — ${result.reasoning}`.slice(0, 500),
        metadata: JSON.stringify({
          icpScore: result.score,
          timingScore: result.timing.score,
          status: newStatus,
          batch: true,
        }),
      },
    });

    return qualified;
  } catch (error) {
    await prisma.lead
      .update({ where: { id: leadId }, data: { status: "DISCOVERED" } })
      .catch(() => {});
    throw error;
  }
}

// ============================================================
// Main Full Pipeline Orchestrator
// ============================================================

export async function runFullPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const startTime = Date.now();
  const {
    userId,
    jobId,
    icpId,
    maxLeads = 50,
    expandCompanies = true,
    expandTopN = 5,
    syncToClose = true,
    enrichmentFeatures,
    apifyDiscoveryEnabled,
    apifyDiscoveryActorId,
  } = options;

  const progress: PipelineProgress = {
    phase: "SEARCHING",
    searched: 0,
    apolloEnriched: 0,
    deduplicated: 0,
    created: 0,
    scored: 0,
    qualified: 0,
    enriched: 0,
    companiesExpanded: 0,
    expandedPeopleFound: 0,
    expandedCreated: 0,
    expandedScored: 0,
    expandedQualified: 0,
    expandedEnriched: 0,
    crmSynced: 0,
    crmCreated: 0,
    crmUpdated: 0,
    errors: [],
    logs: [],
  };

  try {
    addLog(progress, "=== Full SDR Pipeline Started ===");
    addLog(progress, `Config: maxLeads=${maxLeads}, expandCompanies=${expandCompanies}, expandTopN=${expandTopN}, syncToClose=${syncToClose}`);
    await updateJobProgress(jobId, progress);

    // ---- Load ICP ----
    const icp = icpId
      ? await prisma.icpDefinition.findUnique({ where: { id: icpId } })
      : await prisma.icpDefinition.findFirst({ where: { isActive: true } });

    if (!icp) throw new Error("No active ICP definition found");
    addLog(progress, `ICP: "${icp.name}" (threshold: ${icp.scoreThreshold})`);

    // ---- Create Batch ----
    const batch = await prisma.batch.create({
      data: {
        name: `Full Pipeline — ${icp.name} — ${new Date().toLocaleString("en-US", {
          month: "short", day: "numeric", year: "numeric",
          hour: "numeric", minute: "2-digit", hour12: true,
        })}`,
        type: "DISCOVERY",
        icpId: icp.id,
        icpName: icp.name,
        source: "APOLLO_SEARCH",
        jobId,
        createdById: userId,
      },
    });
    addLog(progress, `Batch: "${batch.name}"`);

    // ---- Load API keys ----
    const anthropicApiKey = await getSystemSetting("anthropicApiKey");
    if (!anthropicApiKey) throw new Error("Anthropic API key not configured in Settings");

    const serperApiKey = await getSystemSetting("serperApiKey");
    if (!serperApiKey) throw new Error("Serper API key not configured in Settings");

    const claudeModel = (await getSystemSetting("claudeModel")) || "claude-sonnet-4-20250514";
    addLog(progress, `Claude model: ${claudeModel}`);

    const effectiveEnrichmentFeatures: Partial<EnrichmentFeatures> = {
      webScraping:
        enrichmentFeatures?.webScraping ??
        parseBooleanSetting(await getSystemSetting("enrichmentWebScraping"), false),
      socialIntel:
        enrichmentFeatures?.socialIntel ??
        parseBooleanSetting(await getSystemSetting("enrichmentSocialIntel"), false),
      apifyIntel:
        enrichmentFeatures?.apifyIntel ??
        parseBooleanSetting(await getSystemSetting("apifyEnrichmentEnabled"), false),
      apifyActorId:
        enrichmentFeatures?.apifyActorId ||
        (await getSystemSetting("apifyEnrichmentActorId")) ||
        undefined,
    };

    if (effectiveEnrichmentFeatures.apifyIntel && !effectiveEnrichmentFeatures.apifyActorId) {
      addLog(progress, "Apify enrichment source enabled but no actor ID configured — disabling Apify enrichment", "warn");
      effectiveEnrichmentFeatures.apifyIntel = false;
    }

    const useApifyDiscovery =
      apifyDiscoveryEnabled ??
      parseBooleanSetting(await getSystemSetting("apifyDiscoveryEnabled"), false);
    const configuredApifyDiscoveryActorRaw =
      apifyDiscoveryActorId ||
      (await getSystemSetting("apifyDiscoveryActorId"));
    const configuredApifyDiscoveryActorIds = parseApifyAgentIds(
      configuredApifyDiscoveryActorRaw
    );

    // Serper Places is the primary company discovery source (on by default;
    // disable with setting serperPlacesDiscoveryEnabled=false).
    const useSerperPlaces = parseBooleanSetting(
      await getSystemSetting("serperPlacesDiscoveryEnabled"),
      true
    );
    if (useSerperPlaces) {
      addLog(progress, "Serper Places discovery source enabled (primary company source)");
    }

    if (useApifyDiscovery) {
      if (configuredApifyDiscoveryActorIds.length > 0) {
        addLog(
          progress,
          `Apify discovery source enabled (${configuredApifyDiscoveryActorIds.length} actor${configuredApifyDiscoveryActorIds.length === 1 ? "" : "s"}: ${configuredApifyDiscoveryActorIds.join(", ")})`
        );
      } else {
        addLog(progress, "Apify discovery source enabled (no actor IDs configured)", "warn");
      }
    }
    if (effectiveEnrichmentFeatures.apifyIntel) {
      addLog(
        progress,
        `Apify enrichment source enabled${effectiveEnrichmentFeatures.apifyActorId ? ` (${effectiveEnrichmentFeatures.apifyActorId})` : ""}`
      );
    }

    await updateJobProgress(jobId, progress);

    // ================================================================
    // PHASE 1: Apollo Search
    // ================================================================
    addLog(progress, "");
    addLog(progress, "--- Phase 1: Apollo Discovery ---");
    const apolloParams = mapIcpToApolloParams(icp as IcpRecord);
    let searchResults: Array<{ id: string }> = [];
    let currentPage = 1;

    // Apollo is optional. If no key is configured, skip Apollo and rely on the
    // Apify discovery source below (e.g. Google Maps).
    const apolloKey = await getSystemSetting("apolloApiKey");
    if (!apolloKey) {
      addLog(progress, "Apollo API key not configured — skipping Apollo search, using Apify discovery source only", "warn");
      await updateJobProgress(jobId, progress);
    }

    while (apolloKey && searchResults.length < maxLeads) {
      apolloParams.page = currentPage;
      apolloParams.per_page = Math.min(maxLeads - searchResults.length, 100);

      try {
        const response = await searchPeople(apolloParams);
        searchResults.push(...response.people);
        progress.searched = searchResults.length;
        addLog(progress, `Search page ${currentPage}: ${response.people.length} results (${searchResults.length} total)`);
        await updateJobProgress(jobId, progress);

        if (searchResults.length >= (response.total_entries || 0) || response.people.length === 0) break;
        currentPage++;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Apollo search failed";
        if (searchResults.length > 0) {
          addLog(progress, `Search page ${currentPage} failed: ${message}`, "warn");
          progress.errors.push({ phase: "SEARCHING", message });
          break;
        }
        throw err;
      }
    }

    searchResults = searchResults.slice(0, maxLeads);
    progress.searched = searchResults.length;
    addLog(progress, `Apollo search: ${searchResults.length} prospects found`, "success");

    if (searchResults.length === 0) {
      if (!useApifyDiscovery) {
        addLog(progress, "No results from Apollo and Apify discovery is disabled — pipeline complete", "warn");
        progress.phase = "COMPLETE";
        await updateJobProgress(jobId, progress);
        return buildResult(jobId, progress, startTime);
      }
      addLog(progress, "No results from Apollo — continuing with Apify discovery source", "warn");
    }

    // ================================================================
    // PHASE 2: Apollo Enrichment (get full contact data)
    // ================================================================
    progress.phase = "ENRICHING_APOLLO";
    addLog(progress, "");
    addLog(progress, "--- Phase 2: Apollo Contact Enrichment ---");
    await updateJobProgress(jobId, progress);

    const allPeople: ApolloPerson[] = [];
    let apolloEnrichCount = 0;

    const apolloResults = await runPool(searchResults, CONCURRENCY.apollo, async (result) => {
      const enriched = await enrichPersonById(result.id);
      apolloEnrichCount++;
      if (apolloEnrichCount % 10 === 0 || apolloEnrichCount === searchResults.length) {
        addLog(progress, `Apollo enriched: ${apolloEnrichCount}/${searchResults.length}`);
        await updateJobProgress(jobId, progress);
      }
      return enriched.person;
    });

    for (const r of apolloResults) {
      if (r.status === "fulfilled" && r.value) {
        allPeople.push(r.value);
      } else if (r.status === "rejected") {
        const message = r.reason instanceof Error ? r.reason.message : "Person enrichment failed";
        addLog(progress, `Apollo enrich failed: ${message}`, "warn");
        progress.errors.push({ phase: "ENRICHING_APOLLO", message });
      }
    }
    progress.apolloEnriched = allPeople.length;

    addLog(progress, `Apollo enrichment: ${allPeople.length} contacts with full data`, "success");

    if (allPeople.length === 0 && !useApifyDiscovery && !useSerperPlaces) {
      progress.phase = "COMPLETE";
      addLog(progress, "No contacts after Apollo enrichment and no other discovery source is enabled — pipeline complete", "warn");
      await updateJobProgress(jobId, progress);
      return buildResult(jobId, progress, startTime);
    }

    // ================================================================
    // PHASE 3: Deduplication + Lead Creation
    // ================================================================
    progress.phase = "DEDUPLICATING";
    addLog(progress, "");
    addLog(progress, "--- Phase 3: Deduplication ---");
    await updateJobProgress(jobId, progress);

    const newPeople = await deduplicateResults(allPeople);
    progress.deduplicated = allPeople.length - newPeople.length;
    addLog(progress, `Dedup: ${progress.deduplicated} duplicates removed, ${newPeople.length} new`);

    progress.phase = "CREATING_LEADS";
    let leadIds = await createLeads(newPeople, userId, batch.id);
    addLog(progress, `Created ${leadIds.length} Apollo lead records`, "success");

    // ---- Serper Places: primary company discovery source ----
    // Same Google Maps signals the Apify actor scrapes (rating, review
    // count, website, phone, category) at ~1 credit per ~10 places.
    if (useSerperPlaces && leadIds.length < maxLeads) {
      const remaining = maxLeads - leadIds.length;
      const placesPageKey = `serperPlacesPage_${icp.id}`;
      const placesPage =
        Math.max(1, parseInt((await getSystemSetting(placesPageKey)) || "1", 10) || 1);
      addLog(
        progress,
        `Searching Google Places via Serper for up to ${remaining} leads (page ${placesPage})...`
      );
      await updateJobProgress(jobId, progress);

      try {
        const placeItems = await discoverPlacesForIcp({
          verticals: safeParseArray(icp.targetIndustries),
          locations: icp.targetLocations ? safeParseArray(icp.targetLocations) : [],
          targetCount: remaining,
          page: placesPage,
          onLog: (message) => addLog(progress, message),
        });

        progress.searched += placeItems.length;
        await updateJobProgress(jobId, progress);

        const ingested = await createLeadsFromApifyDatasetItems(placeItems, userId, {
          batchId: batch.id,
          maxToCreate: remaining,
          source: "GOOGLE_MAPS",
        });
        leadIds = [...leadIds, ...ingested.leadIds];
        addLog(
          progress,
          `Serper Places: ${ingested.leadIds.length} leads created (${ingested.parsed} parsed, ${ingested.duplicates} duplicates, ${ingested.skipped} skipped)`,
          ingested.leadIds.length > 0 ? "success" : "warn"
        );

        // Rotate the page cursor so the next run pulls fresh places.
        await prisma.systemSetting.upsert({
          where: { key: placesPageKey },
          create: { key: placesPageKey, value: String((placesPage % 3) + 1) },
          update: { value: String((placesPage % 3) + 1) },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Serper Places discovery failed";
        progress.errors.push({ phase: "SEARCHING", message: `Serper Places: ${message}` });
        addLog(progress, `Serper Places discovery failed: ${message}`, "warn");
      }
    }

    if (useApifyDiscovery) {
      if (configuredApifyDiscoveryActorIds.length === 0) {
        addLog(progress, "Apify discovery source enabled but no actor IDs configured — skipping", "warn");
      } else if (leadIds.length >= maxLeads) {
        addLog(progress, "Discovery limit already reached — skipping Apify discovery source");
      } else {
        for (let actorIndex = 0; actorIndex < configuredApifyDiscoveryActorIds.length; actorIndex++) {
          if (leadIds.length >= maxLeads) break;
          const actorRef = configuredApifyDiscoveryActorIds[actorIndex];
          const { agentType, agentId } = parseApifyAgentReference(actorRef);
          const remaining = maxLeads - leadIds.length;

          if (!agentId) {
            addLog(progress, `Skipping invalid Apify source reference: "${actorRef}"`, "warn");
            continue;
          }

          const agentLabel = agentType === "TASK" ? "task" : "actor";

          addLog(
            progress,
            `Running Apify discovery ${agentLabel} ${actorIndex + 1}/${configuredApifyDiscoveryActorIds.length} (${actorRef}) for up to ${remaining} additional leads...`
          );
          await updateJobProgress(jobId, progress);

          try {
            const isMaps = isGoogleMapsActor(actorRef);
            const isFbAds = !isMaps && isFacebookAdsActor(actorRef);
            const actorInput = isMaps
              ? buildGoogleMapsActorInput(icp as IcpRecord, remaining)
              : isFbAds
              ? buildFacebookAdsActorInput(icp as IcpRecord, remaining)
              : {
                  icpName: icp.name,
                  icpDescription: icp.richDescription,
                  targetTitles: safeParseArray(icp.targetTitles),
                  targetSeniority: safeParseArray(icp.targetSeniority),
                  targetIndustries: safeParseArray(icp.targetIndustries),
                  targetLocations: icp.targetLocations ? safeParseArray(icp.targetLocations) : [],
                  companySizeMin: icp.companySizeMin,
                  companySizeMax: icp.companySizeMax,
                  maxLeads: remaining,
                };
            const leadSource = isFbAds ? "FACEBOOK_ADS" : isMaps ? "GOOGLE_MAPS" : "APIFY_ACTOR";
            if (isMaps) {
              addLog(progress, `Apify Google Maps actor detected — searching ${safeParseArray(icp.targetIndustries).length || 1} verticals near ${(icp.targetLocations ? safeParseArray(icp.targetLocations)[0] : null) || "United States"}`);
            } else if (isFbAds) {
              addLog(progress, `Apify Facebook Ads Library actor detected — searching active advertisers in ${safeParseArray(icp.targetIndustries).length || 1} verticals${icp.targetLocations ? ` near ${safeParseArray(icp.targetLocations)[0]}` : ""}`);
            }

            const apifyResult = await runApifyAgent({
              agentType,
              agentId,
              input: actorInput,
              waitForFinishSecs: 60,
              fetchDatasetItems: true,
              datasetItemsLimit: Math.min(remaining * 4, 2000),
              cleanDatasetItems: true,
            });

            progress.searched += apifyResult.datasetItems.length;
            addLog(
              progress,
              `Apify ${agentLabel} ${actorRef} run ${apifyResult.run.id} returned ${apifyResult.datasetItems.length} dataset items (status: ${apifyResult.run.status})`
            );
            await updateJobProgress(jobId, progress);

            const ingested = await createLeadsFromApifyDatasetItems(
              apifyResult.datasetItems,
              userId,
              {
                batchId: batch.id,
                maxToCreate: remaining,
                source: leadSource,
                // FB Ads Library search is fuzzy — gate to on-vertical hits
                ...(isFbAds
                  ? { requireKeywords: safeParseArray(icp.targetIndustries) as string[] }
                  : {}),
              }
            );
            leadIds = [...leadIds, ...ingested.leadIds];
            addLog(
              progress,
              `Apify ${agentLabel} ${actorRef}: ${ingested.leadIds.length} leads created (${ingested.parsed} parsed, ${ingested.duplicates} duplicates, ${ingested.skipped} skipped)`,
              ingested.leadIds.length > 0 ? "success" : "warn"
            );
          } catch (err) {
            const message = err instanceof Error ? err.message : "Apify discovery source failed";
            progress.errors.push({ phase: "SEARCHING", message: `Apify discovery (${actorRef}): ${message}` });
            addLog(progress, `Apify discovery source ${actorRef} failed: ${message}`, "warn");
          }
        }
      }
    }

    progress.created = leadIds.length;
    addLog(progress, `Created ${leadIds.length} total lead records`, "success");

    if (leadIds.length === 0) {
      progress.phase = "COMPLETE";
      addLog(progress, "No leads created from enabled discovery sources — pipeline complete", "warn");
      await updateJobProgress(jobId, progress);
      return buildResult(jobId, progress, startTime);
    }

    await prisma.batch.update({
      where: { id: batch.id },
      data: { totalLeads: leadIds.length },
    });
    await updateJobProgress(jobId, progress);

    // ================================================================
    // PHASE 4: ICP Scoring
    // ================================================================
    progress.phase = "SCORING";
    addLog(progress, "");
    addLog(progress, `--- Phase 4: ICP Scoring (${leadIds.length} leads) ---`);
    await updateJobProgress(jobId, progress);

    await runPool(leadIds, CONCURRENCY.scoring, async (leadId) => {
      try {
        const leadInfo = await prisma.lead.findUnique({
          where: { id: leadId },
          select: { firstName: true, lastName: true, companyName: true },
        });

        const qualified = await scoreLead(leadId, icp as IcpRecord, userId, anthropicApiKey, claudeModel);
        progress.scored++;
        if (qualified) progress.qualified++;

        const scored = await prisma.lead.findUnique({
          where: { id: leadId },
          select: { icpScore: true },
        });
        const scoreVal = scored?.icpScore != null ? Math.round(scored.icpScore) : "?";
        const name = leadInfo ? `${leadInfo.firstName} ${leadInfo.lastName}` : "Unknown";

        addLog(
          progress,
          `Score ${progress.scored}/${leadIds.length}: ${name} — ${scoreVal}/100 ${qualified ? "QUALIFIED" : "DISQUALIFIED"}`,
          qualified ? "success" : "warn"
        );
        await updateJobProgress(jobId, progress);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Scoring failed";
        progress.errors.push({ leadId, phase: "SCORING", message });
        progress.scored++;
        addLog(progress, `Score error ${progress.scored}/${leadIds.length}: ${message}`, "error");
        await updateJobProgress(jobId, progress);
      }
    });

    addLog(progress, `Scoring complete: ${progress.qualified} qualified / ${progress.scored} total`, "success");

    // ================================================================
    // PHASE 5: Enrich Qualified Leads
    // ================================================================
    progress.phase = "ENRICHING";
    addLog(progress, "");
    addLog(progress, "--- Phase 5: Deep Enrichment (Serper + Claude) ---");
    await updateJobProgress(jobId, progress);

    const qualifiedLeads = await prisma.lead.findMany({
      where: { id: { in: leadIds }, status: "QUALIFIED" },
      select: { id: true, firstName: true, lastName: true, companyName: true },
    });

    addLog(progress, `Enriching ${qualifiedLeads.length} qualified leads...`);

    await runPool(qualifiedLeads, CONCURRENCY.enrichment, async (ql) => {
      try {
        const { ambiguous } = await enrichSingleLead(ql.id, userId, serperApiKey, anthropicApiKey, claudeModel, effectiveEnrichmentFeatures);
        if (ambiguous) {
          addLog(progress, `Disqualified during enrichment: ${ql.companyName} — ambiguous identity (multiple businesses share this name)`, "warn");
        } else {
          progress.enriched++;
          addLog(progress, `Enriched ${progress.enriched}/${qualifiedLeads.length}: ${ql.firstName} ${ql.lastName} (${ql.companyName})`, "success");
        }
        await updateJobProgress(jobId, progress);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Enrichment failed";
        progress.errors.push({ leadId: ql.id, phase: "ENRICHING", message });
        addLog(progress, `Enrich error: ${ql.firstName} ${ql.lastName} — ${message}`, "error");
        await updateJobProgress(jobId, progress);
      }
    });

    addLog(progress, `Enrichment complete: ${progress.enriched}/${qualifiedLeads.length}`, "success");

    // ================================================================
    // PHASE 6: Company Expansion (find similar)
    // ================================================================
    if (expandCompanies && apolloKey && progress.qualified > 0) {
      progress.phase = "EXPANDING";
      addLog(progress, "");
      addLog(progress, `--- Phase 6: Company Expansion (top ${expandTopN} companies) ---`);
      await updateJobProgress(jobId, progress);

      // Find top-scoring companies by avg ICP score
      const topCompanies = await prisma.lead.groupBy({
        by: ["companyDomain", "companyName"],
        where: {
          id: { in: leadIds },
          status: { in: ["QUALIFIED", "ENRICHED"] },
          companyDomain: { not: null },
        },
        _avg: { icpScore: true },
        _count: true,
        orderBy: { _avg: { icpScore: "desc" } },
        take: expandTopN,
      });

      const expansionDomains = topCompanies
        .filter((c) => c.companyDomain)
        .map((c) => ({ domain: c.companyDomain!, companyName: c.companyName }));

      if (expansionDomains.length === 0) {
        addLog(progress, "No companies with domains to expand — skipping", "warn");
      } else {
        addLog(progress, `Expanding ${expansionDomains.length} companies: ${expansionDomains.map((d) => d.companyName).join(", ")}`);
        await updateJobProgress(jobId, progress);

        const baseParams = mapIcpToApolloParams(icp as IcpRecord);
        const expandedPeople: ApolloPerson[] = [];

        for (let i = 0; i < expansionDomains.length; i++) {
          const { domain, companyName } = expansionDomains[i];
          try {
            const searchParams: ApolloPersonSearchParams = {
              ...baseParams,
              q_organization_domains: [domain],
              per_page: 25,
              page: 1,
            };
            const response = await searchPeople(searchParams);
            addLog(progress, `${companyName}: ${response.people.length} people found`);

            for (const person of response.people) {
              try {
                const enriched = await enrichPersonById(person.id);
                if (enriched.person) expandedPeople.push(enriched.person);
              } catch { /* skip individual failures */ }
            }

            progress.companiesExpanded++;
            progress.expandedPeopleFound = expandedPeople.length;
            await updateJobProgress(jobId, progress);
          } catch (err) {
            const message = err instanceof Error ? err.message : "Expansion search failed";
            progress.errors.push({ phase: "EXPANDING", message: `${companyName}: ${message}` });
            addLog(progress, `Expansion error for ${companyName}: ${message}`, "error");
          }
        }

        addLog(progress, `Expansion search: ${expandedPeople.length} people from ${progress.companiesExpanded} companies`, "success");

        if (expandedPeople.length > 0) {
          // Deduplicate expanded results
          const newExpanded = await deduplicateResults(expandedPeople);
          addLog(progress, `Expansion dedup: ${expandedPeople.length - newExpanded.length} duplicates, ${newExpanded.length} new`);

          if (newExpanded.length > 0) {
            // Create expanded leads
            const expandedLeadIds = await createLeads(newExpanded, userId, batch.id, "COMPANY_EXPANSION");
            progress.expandedCreated = expandedLeadIds.length;
            addLog(progress, `Created ${expandedLeadIds.length} expanded leads`, "success");

            // Update batch count
            await prisma.batch.update({
              where: { id: batch.id },
              data: { totalLeads: { increment: expandedLeadIds.length } },
            });

            // Score expanded leads
            progress.phase = "SCORING_EXPANDED";
            addLog(progress, "");
            addLog(progress, `--- Phase 7: Scoring Expanded Leads (${expandedLeadIds.length}) ---`);
            await updateJobProgress(jobId, progress);

            await runPool(expandedLeadIds, CONCURRENCY.scoring, async (leadId) => {
              try {
                const qualified = await scoreLead(leadId, icp as IcpRecord, userId, anthropicApiKey, claudeModel);
                progress.expandedScored++;
                if (qualified) progress.expandedQualified++;

                if (progress.expandedScored % 5 === 0 || progress.expandedScored === expandedLeadIds.length) {
                  addLog(progress, `Scored ${progress.expandedScored}/${expandedLeadIds.length} expanded (${progress.expandedQualified} qualified)`);
                  await updateJobProgress(jobId, progress);
                }
              } catch (err) {
                const message = err instanceof Error ? err.message : "Scoring failed";
                progress.errors.push({ leadId, phase: "SCORING_EXPANDED", message });
                progress.expandedScored++;
              }
            });

            addLog(progress, `Expanded scoring: ${progress.expandedQualified} qualified / ${progress.expandedScored} total`, "success");

            // Enrich qualified expanded leads
            progress.phase = "ENRICHING_EXPANDED";
            addLog(progress, "");
            addLog(progress, "--- Phase 8: Enriching Expanded Leads ---");
            await updateJobProgress(jobId, progress);

            const qualifiedExpanded = await prisma.lead.findMany({
              where: { id: { in: expandedLeadIds }, status: "QUALIFIED" },
              select: { id: true, firstName: true, lastName: true, companyName: true },
            });

            await runPool(qualifiedExpanded, CONCURRENCY.enrichment, async (ql) => {
              try {
                const { ambiguous } = await enrichSingleLead(ql.id, userId, serperApiKey, anthropicApiKey, claudeModel, effectiveEnrichmentFeatures);
                if (ambiguous) {
                  addLog(progress, `Disqualified during enrichment: ${ql.companyName} — ambiguous identity`, "warn");
                } else {
                  progress.expandedEnriched++;
                  addLog(progress, `Enriched expanded ${progress.expandedEnriched}/${qualifiedExpanded.length}: ${ql.firstName} ${ql.lastName}`, "success");
                }
                await updateJobProgress(jobId, progress);
              } catch (err) {
                const message = err instanceof Error ? err.message : "Enrichment failed";
                progress.errors.push({ leadId: ql.id, phase: "ENRICHING_EXPANDED", message });
                addLog(progress, `Enrich error: ${ql.firstName} ${ql.lastName} — ${message}`, "error");
              }
            });

            addLog(progress, `Expanded enrichment complete: ${progress.expandedEnriched}/${qualifiedExpanded.length}`, "success");
          }
        }
      }
    } else if (expandCompanies && !apolloKey) {
      addLog(progress, "");
      addLog(progress, "Company expansion: skipped (requires Apollo, which is not configured)", "warn");
    } else if (!expandCompanies) {
      addLog(progress, "");
      addLog(progress, "Company expansion: skipped (disabled)");
    }

    // ================================================================
    // PHASE 7/9: Close CRM Sync
    // ================================================================
    if (syncToClose) {
      progress.phase = "SYNCING_CRM";
      addLog(progress, "");
      addLog(progress, "--- Final Phase: Close CRM Sync ---");
      await updateJobProgress(jobId, progress);

      const closeKeyResult = await resolveCloseApiKey();
      if (!closeKeyResult.apiKey) {
        addLog(progress, `${closeKeyResult.error || "Close API key not configured"} — skipping CRM sync`, "warn");
      } else {
        const closeSyncConfig = await loadCloseSyncConfig();
        if (closeSyncConfig.targetSmartViewName) {
          addLog(progress, `Close sync target Smart View: ${closeSyncConfig.targetSmartViewName}`);
        }
        if (closeSyncConfig.additionalTags && closeSyncConfig.additionalTags.length > 0) {
          addLog(progress, `Close sync default tags: ${closeSyncConfig.additionalTags.join(", ")}`);
        }

        // Get all enriched leads from this pipeline run
        const enrichedLeads = await prisma.lead.findMany({
          where: {
            batchId: batch.id,
            status: "ENRICHED",
            closeLeadId: null, // Not yet synced
          },
        });

        addLog(progress, `Syncing ${enrichedLeads.length} enriched leads to Close CRM...`);
        await updateJobProgress(jobId, progress);

        await runPool(enrichedLeads, CONCURRENCY.crm, async (lead) => {
          try {
            const result: SyncResult = await syncLeadToClose(
              lead as Parameters<typeof syncLeadToClose>[0],
              closeSyncConfig
            );

            await prisma.lead.update({
              where: { id: lead.id },
              data: {
                closeLeadId: result.closeLeadId,
                closeSyncedAt: new Date(),
                closeTags:
                  result.appliedTags.length > 0
                    ? JSON.stringify(result.appliedTags)
                    : null,
              },
            });

            await prisma.activity.create({
              data: {
                leadId: lead.id,
                userId,
                type: "CRM_SYNCED",
                title: `Synced to Close CRM (${result.action})`,
                description: `${lead.firstName} ${lead.lastName} at ${lead.companyName}`,
                metadata: JSON.stringify({
                  closeLeadId: result.closeLeadId,
                  action: result.action,
                  syncType: result.action,
                  appliedTags: result.appliedTags,
                  targetSmartViewName: result.targetSmartViewName || null,
                  pipeline: true,
                }),
              },
            });

            progress.crmSynced++;
            if (result.action === "created") progress.crmCreated++;
            else progress.crmUpdated++;

            if (progress.crmSynced % 5 === 0 || progress.crmSynced === enrichedLeads.length) {
              addLog(progress, `CRM sync: ${progress.crmSynced}/${enrichedLeads.length} (${progress.crmCreated} created, ${progress.crmUpdated} updated)`);
              await updateJobProgress(jobId, progress);
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : "CRM sync failed";
            progress.errors.push({ leadId: lead.id, phase: "SYNCING_CRM", message });
            addLog(progress, `CRM sync error: ${lead.firstName} ${lead.lastName} — ${message}`, "error");
            await updateJobProgress(jobId, progress);
          }
        });

        addLog(progress, `CRM sync complete: ${progress.crmSynced} synced (${progress.crmCreated} new, ${progress.crmUpdated} updated)`, "success");
      }
    } else {
      addLog(progress, "");
      addLog(progress, "Close CRM sync: skipped (disabled)");
    }

    // ================================================================
    // COMPLETE
    // ================================================================
    const duration = Math.round((Date.now() - startTime) / 1000);
    const totalEnriched = progress.enriched + progress.expandedEnriched;
    const totalQualified = progress.qualified + progress.expandedQualified;

    progress.phase = "COMPLETE";
    addLog(progress, "");
    addLog(progress, "=== Pipeline Complete ===");
    addLog(progress, `Duration: ${duration}s`);
    addLog(progress, `Searched: ${progress.searched} | Created: ${progress.created + progress.expandedCreated} | Qualified: ${totalQualified} | Enriched: ${totalEnriched} | CRM Synced: ${progress.crmSynced}`, "success");
    if (progress.errors.length > 0) {
      addLog(progress, `Errors: ${progress.errors.length}`, "warn");
    }
    await updateJobProgress(jobId, progress);

    // Update daily metrics for dashboard
    try {
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const totalCreated = progress.created + progress.expandedCreated;
      const totalQual = progress.qualified + progress.expandedQualified;
      const totalEnr = progress.enriched + progress.expandedEnriched;
      await prisma.dailyMetrics.upsert({
        where: { date: today },
        create: {
          date: today,
          leadsDiscovered: totalCreated,
          leadsQualified: totalQual,
          leadsEnriched: totalEnr,
        },
        update: {
          leadsDiscovered: { increment: totalCreated },
          leadsQualified: { increment: totalQual },
          leadsEnriched: { increment: totalEnr },
        },
      });
    } catch (err) {
      console.error("Failed to update daily metrics:", err);
    }

    // Log pipeline activity
    await prisma.activity.create({
      data: {
        userId,
        type: "DISCOVERY_STARTED",
        title: `Full pipeline complete: ${totalEnriched} enriched, ${progress.crmSynced} synced`,
        description: `ICP: ${icp.name} | Searched: ${progress.searched} | Created: ${progress.created + progress.expandedCreated} | Qualified: ${totalQualified} | Enriched: ${totalEnriched} | Companies expanded: ${progress.companiesExpanded} | CRM synced: ${progress.crmSynced}`,
        metadata: JSON.stringify({
          jobId,
          icpId: icp.id,
          icpName: icp.name,
          batchId: batch.id,
          durationMs: Date.now() - startTime,
          ...progress,
          logs: undefined, // Don't store full logs in activity
        }),
      },
    });

    return buildResult(jobId, progress, startTime);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pipeline failed";
    progress.phase = "FAILED";
    progress.errors.push({ phase: "PIPELINE", message });
    addLog(progress, `Pipeline failed: ${message}`, "error");
    await updateJobProgress(jobId, progress);
    throw error;
  }
}

function buildResult(jobId: string, progress: PipelineProgress, startTime: number): PipelineResult {
  return {
    jobId,
    totalSearched: progress.searched,
    totalCreated: progress.created + progress.expandedCreated,
    totalQualified: progress.qualified + progress.expandedQualified,
    totalEnriched: progress.enriched + progress.expandedEnriched,
    totalExpanded: progress.expandedCreated,
    totalCrmSynced: progress.crmSynced,
    errors: progress.errors,
    durationMs: Date.now() - startTime,
  };
}
