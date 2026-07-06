// ============================================================
// Enrichment Provider Abstraction Layer
// Unified interface for all data enrichment sources.
// Allows swapping/adding providers without touching pipeline code.
// ============================================================

import { scrapeCompanyWebsite, scrapeCareerPage, type ScrapeResult } from "./scraper";
import { getSocialIntelligence, type SocialIntelligence } from "./social";
import { parseApifyAgentIds, runApifyAgent } from "./apify";

// ============================================================
// Types
// ============================================================

export interface EnrichmentContext {
  firstName: string;
  lastName: string;
  companyName: string;
  companyDomain?: string | null;
  linkedinUrl?: string | null;
  title?: string | null;
  industry?: string | null;
  companyLocation?: string | null;
}

export interface WebsiteData {
  pages: ScrapeResult[];
  careerPage: ScrapeResult | null;
}

export interface MultiSourceEnrichment {
  searchResults: Record<string, unknown>[];
  websiteData: WebsiteData;
  socialData: SocialIntelligence;
  apifyData: {
    runId: string | null;
    status: string | null;
    actorRuns: Array<{
      actorId: string;
      runId: string | null;
      status: string | null;
      itemCount: number;
      error?: string;
    }>;
    items: Record<string, unknown>[];
  };
}

// ============================================================
// Feature Flags — control which enrichment sources are active
// ============================================================

export interface EnrichmentFeatures {
  webSearch: boolean;    // Serper search (always on by default)
  webScraping: boolean;  // Jina/Firecrawl website scraping
  socialIntel: boolean;  // LinkedIn/Twitter social intelligence
  apifyIntel: boolean;   // Additional context via Apify actor
  apifyActorId?: string; // Actor ID used for Apify enrichment context
}

const DEFAULT_FEATURES: EnrichmentFeatures = {
  webSearch: true,
  webScraping: true,
  socialIntel: true,
  apifyIntel: false,
};

// ============================================================
// Multi-Source Enrichment Orchestrator
// ============================================================

/**
 * Run all enrichment data sources in parallel for a lead.
 * Returns combined data from search, scraping, and social sources.
 *
 * Each source is independent — failures in one don't block others.
 */
export async function gatherMultiSourceData(
  context: EnrichmentContext,
  serperApiKey: string,
  features: Partial<EnrichmentFeatures> = {}
): Promise<MultiSourceEnrichment> {
  const opts = { ...DEFAULT_FEATURES, ...features };

  // Build all enrichment tasks
  const tasks: {
    search: Promise<Record<string, unknown>[]>;
    website: Promise<WebsiteData>;
    social: Promise<SocialIntelligence>;
    apify: Promise<{
      runId: string | null;
      status: string | null;
      actorRuns: Array<{
        actorId: string;
        runId: string | null;
        status: string | null;
        itemCount: number;
        error?: string;
      }>;
      items: Record<string, unknown>[];
    }>;
  } = {
    search: opts.webSearch
      ? runSearchQueries(context, serperApiKey)
      : Promise.resolve([]),
    website: opts.webScraping && context.companyDomain
      ? runWebsiteScraping(context.companyDomain)
      : Promise.resolve({ pages: [], careerPage: null }),
    social: opts.socialIntel
      ? runSocialIntelligence(context)
      : Promise.resolve({ posts: [], profiles: [], topicsOfInterest: [] }),
    apify: opts.apifyIntel && opts.apifyActorId
      ? runApifyIntelligence(context, opts.apifyActorId)
      : Promise.resolve({ runId: null, status: null, actorRuns: [], items: [] }),
  };

  // Run all in parallel — each catches its own errors
  const [searchResults, websiteData, socialData, apifyData] = await Promise.all([
    tasks.search,
    tasks.website,
    tasks.social,
    tasks.apify,
  ]);

  return { searchResults, websiteData, socialData, apifyData };
}

// ============================================================
// Individual Source Runners
// ============================================================

const SERPER_MAX_RETRIES = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(retryAfter: string | null): number | null {
  if (!retryAfter) return null;
  const asNumber = Number(retryAfter);
  if (!Number.isNaN(asNumber) && asNumber > 0) {
    return asNumber * 1000;
  }

  const dateMs = Date.parse(retryAfter);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }

  return null;
}

async function searchSerperWithRetry(
  query: string,
  serperApiKey: string
): Promise<Record<string, unknown> | null> {
  for (let attempt = 1; attempt <= SERPER_MAX_RETRIES; attempt++) {
    let response: Response;

    try {
      response = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "X-API-KEY": serperApiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ q: query, num: 10 }),
      });
    } catch (error) {
      if (attempt < SERPER_MAX_RETRIES) {
        await sleep(300 * attempt);
        continue;
      }
      console.warn(`Serper request failed after ${attempt} attempts for query "${query}"`, error);
      return null;
    }

    if (response.ok) {
      const data = await response.json();
      return { query, ...data } as Record<string, unknown>;
    }

    const retryable =
      response.status === 429 ||
      response.status === 408 ||
      response.status >= 500;

    if (retryable && attempt < SERPER_MAX_RETRIES) {
      const retryAfterMs = parseRetryAfterMs(response.headers.get("Retry-After"));
      const backoffMs = retryAfterMs ?? 400 * Math.pow(2, attempt - 1);
      await sleep(Math.min(backoffMs, 4000));
      continue;
    }

    const bodyText = await response.text().catch(() => "");
    console.warn(
      `Serper returned ${response.status} for query "${query}"` +
      (bodyText ? `: ${bodyText.slice(0, 120)}` : "")
    );
    return null;
  }

  return null;
}

// ============================================================
// DuckDuckGo search (free — no API key, no per-query cost)
// ============================================================
// Used when no Serper key is passed (e.g. the manual Re-Enrich button).
// Scrapes the DuckDuckGo HTML endpoint and normalizes results to the same
// { query, organic: [{title, link, snippet}] } shape Serper returns, so
// everything downstream is identical.

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(s: string): string {
  return decodeHtmlEntities(s.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

async function searchDuckDuckGo(
  query: string
): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
          Accept: "text/html",
        },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!response.ok) {
      console.warn(`DuckDuckGo returned ${response.status} for query "${query}"`);
      return null;
    }
    const html = await response.text();

    const organic: Array<{ title: string; link: string; snippet: string }> = [];
    // Attribute order varies (href can precede class) — match the whole
    // anchor tag, then pull href out of the attribute blob.
    const links = Array.from(
      html.matchAll(/<a\b([^>]*\bresult__a\b[^>]*)>([\s\S]*?)<\/a>/g)
    );
    const snippets = Array.from(
      html.matchAll(
        /<(?:a|div|td)\b[^>]*\bresult__snippet\b[^>]*>([\s\S]*?)<\/(?:a|div|td)>/g
      )
    );
    for (let i = 0; i < Math.min(links.length, 8); i++) {
      const hrefMatch = links[i][1].match(/href="([^"]+)"/);
      // DDG wraps result links as //duckduckgo.com/l/?uddg=<encoded-url>&…
      let href = hrefMatch ? hrefMatch[1] : "";
      const uddg = href.match(/[?&]uddg=([^&]+)/);
      if (uddg) href = decodeURIComponent(uddg[1]);
      if (!href) continue;
      organic.push({
        title: stripTags(links[i][2]),
        link: href,
        snippet: snippets[i] ? stripTags(snippets[i][1]) : "",
      });
    }

    if (organic.length === 0) return null;
    return { query, source: "duckduckgo", organic };
  } catch (error) {
    console.warn(`DuckDuckGo search failed for query "${query}"`, error);
    return null;
  }
}

async function runSearchQueries(
  context: EnrichmentContext,
  serperApiKey: string
): Promise<Record<string, unknown>[]> {
  const loc = context.companyLocation ? ` ${context.companyLocation}` : "";
  const queries = [
    `${context.companyName}${loc} owner`,
    // Phrases that surface the owner's actual name (BBB listings, news,
    // "owned by John Smith" mentions, LinkedIn profiles).
    `"${context.companyName}"${loc} "owned by" OR founder OR president`,
    `${context.companyName}${loc} contact email`,
    `${context.companyName}${loc}`,
  ];

  // Import trackUsage once upfront (not per query)
  const { trackUsage } = await import("./cost-tracking");

  const results: Record<string, unknown>[] = [];

  // Execute per-lead queries sequentially to avoid burst rate-limit spikes.
  // No Serper key = free mode: DuckDuckGo HTML search, zero cost.
  for (const query of queries) {
    const data = serperApiKey
      ? await searchSerperWithRetry(query, serperApiKey)
      : await searchDuckDuckGo(query);
    if (!data) continue;

    if (serperApiKey) {
      void trackUsage({ serperQueries: 1, estimatedCostCents: 1 });
    } else {
      await sleep(400); // be polite to DuckDuckGo between queries
    }
    results.push(data);
  }

  return results;
}

async function runWebsiteScraping(domain: string): Promise<WebsiteData> {
  try {
    const [pages, careerPage] = await Promise.all([
      scrapeCompanyWebsite(domain).catch(() => [] as ScrapeResult[]),
      scrapeCareerPage(domain).catch(() => null),
    ]);
    return { pages, careerPage };
  } catch (err) {
    console.error("Website scraping failed:", err);
    return { pages: [], careerPage: null };
  }
}

async function runSocialIntelligence(
  context: EnrichmentContext
): Promise<SocialIntelligence> {
  try {
    return await getSocialIntelligence(
      context.firstName,
      context.lastName,
      context.companyName,
      context.linkedinUrl
    );
  } catch (err) {
    console.error("Social intelligence failed:", err);
    return { posts: [], profiles: [], topicsOfInterest: [] };
  }
}

async function runApifyIntelligence(
  context: EnrichmentContext,
  actorIdsRaw: string
): Promise<{
  runId: string | null;
  status: string | null;
  actorRuns: Array<{
    actorId: string;
    runId: string | null;
    status: string | null;
    itemCount: number;
    error?: string;
  }>;
  items: Record<string, unknown>[];
}> {
  const parseApifyAgentReference = (agentRef: string): {
    agentType: "ACTOR" | "TASK";
    agentId: string;
  } => {
    const normalized = agentRef.trim();
    const lower = normalized.toLowerCase();
    if (lower.startsWith("task:")) {
      return { agentType: "TASK", agentId: normalized.slice(5).trim() };
    }
    if (lower.startsWith("task/")) {
      return { agentType: "TASK", agentId: normalized.slice(5).trim() };
    }
    return { agentType: "ACTOR", agentId: normalized };
  };

  const actorIds = parseApifyAgentIds(actorIdsRaw);
  if (actorIds.length === 0) {
    return { runId: null, status: null, actorRuns: [], items: [] };
  }

  const actorRuns: Array<{
    actorId: string;
    runId: string | null;
    status: string | null;
    itemCount: number;
    error?: string;
  }> = [];
  const mergedItems: Record<string, unknown>[] = [];

  for (const actorRef of actorIds) {
    const { agentType, agentId } = parseApifyAgentReference(actorRef);
    const agentLabel = agentType === "TASK" ? "task" : "actor";
    if (!agentId) {
      actorRuns.push({
        actorId: actorRef,
        runId: null,
        status: "FAILED",
        itemCount: 0,
        error: `Invalid Apify source reference: ${actorRef}`,
      });
      continue;
    }

    try {
      const result = await runApifyAgent({
        agentType,
        agentId,
        input: {
          firstName: context.firstName,
          lastName: context.lastName,
          fullName: `${context.firstName} ${context.lastName}`.trim(),
          companyName: context.companyName,
          companyDomain: context.companyDomain,
          linkedinUrl: context.linkedinUrl,
          title: context.title,
          industry: context.industry,
          query: `${context.firstName} ${context.lastName} ${context.companyName}`.trim(),
        },
        waitForFinishSecs: 60,
        fetchDatasetItems: true,
        datasetItemsLimit: 100,
        cleanDatasetItems: true,
      });

      actorRuns.push({
        actorId: actorRef,
        runId: result.run.id,
        status: result.run.status,
        itemCount: result.datasetItems.length,
      });

      for (const rawItem of result.datasetItems) {
        const base =
          rawItem && typeof rawItem === "object"
            ? (rawItem as Record<string, unknown>)
            : { value: rawItem };
        mergedItems.push({
          ...base,
          _apifyActorId: actorRef,
          _apifyAgentType: agentType,
          _apifyRunId: result.run.id,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error(`Apify enrichment intelligence failed for ${agentLabel} ${actorRef}:`, err);
      actorRuns.push({
        actorId: actorRef,
        runId: null,
        status: "FAILED",
        itemCount: 0,
        error: message,
      });
    }
  }

  const firstSuccessfulRun = actorRuns.find((run) => run.runId);
  const overallStatus =
    actorRuns.find((run) => run.status === "SUCCEEDED")?.status ||
    firstSuccessfulRun?.status ||
    actorRuns[0]?.status ||
    null;

  return {
    runId: firstSuccessfulRun?.runId || null,
    status: overallStatus,
    actorRuns,
    items: mergedItems,
  };
}

// ============================================================
// Data Merging Utilities
// ============================================================

/**
 * Format multi-source data into a text block for Claude analysis.
 * Structures the data from all sources into a single research document.
 */
export function formatForClaudeAnalysis(data: MultiSourceEnrichment): string {
  const sections: string[] = [];

  // Section 1: Web Search Results
  if (data.searchResults.length > 0) {
    sections.push("=== WEB SEARCH RESULTS ===");
    sections.push(JSON.stringify(data.searchResults, null, 2).slice(0, 4000));
  }

  // Section 2: Company Website Content
  if (data.websiteData.pages.length > 0) {
    sections.push("\n=== COMPANY WEBSITE (SCRAPED) ===");
    for (const page of data.websiteData.pages) {
      sections.push(`--- ${page.url} ---`);
      sections.push(page.content.slice(0, 2000)); // Limit per page (keeps prompt small for rate limits)
    }
  }

  // Section 3: Career Page
  if (data.websiteData.careerPage) {
    sections.push("\n=== CAREER PAGE (SCRAPED) ===");
    sections.push(`URL: ${data.websiteData.careerPage.url}`);
    sections.push(data.websiteData.careerPage.content.slice(0, 1500));
  }

  // Section 4: Social Media Activity
  if (data.socialData.posts.length > 0) {
    sections.push("\n=== SOCIAL MEDIA ACTIVITY ===");
    for (const post of data.socialData.posts) {
      sections.push(`[${post.platform.toUpperCase()}] ${post.title}`);
      sections.push(`${post.snippet}`);
      sections.push(`URL: ${post.url}`);
      if (post.date) sections.push(`Date: ${post.date}`);
      sections.push("");
    }
  }

  // Section 5: Topics of Interest
  if (data.socialData.topicsOfInterest.length > 0) {
    sections.push("\n=== TOPICS OF INTEREST (from social activity) ===");
    sections.push(data.socialData.topicsOfInterest.join(", "));
  }

  // Section 6: Apify Actor Results
  if (data.apifyData.items.length > 0) {
    sections.push("\n=== APIFY ACTOR RESULTS ===");
    if (data.apifyData.actorRuns.length > 0) {
      for (const run of data.apifyData.actorRuns) {
        const status = run.status || "unknown";
        const runId = run.runId || "n/a";
        sections.push(
          `Actor ${run.actorId} — run ${runId} (${status}), ${run.itemCount} item${run.itemCount === 1 ? "" : "s"}`
        );
        if (run.error) {
          sections.push(`Actor error: ${run.error}`);
        }
      }
    } else {
      if (data.apifyData.runId) {
        sections.push(`Run ID: ${data.apifyData.runId}`);
      }
      if (data.apifyData.status) {
        sections.push(`Run Status: ${data.apifyData.status}`);
      }
    }
    sections.push(JSON.stringify(data.apifyData.items, null, 2));
  }

  // Hard cap the whole research document so a single enrichment call stays well
  // within Anthropic's input-token-per-minute rate limit.
  return sections.join("\n").slice(0, 14000);
}
