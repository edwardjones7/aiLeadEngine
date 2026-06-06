// ============================================================
// Web Scraping Service
// Extracts structured content from URLs using Jina Reader (free)
// or Firecrawl (optional, higher quality).
// ============================================================

import { trackUsage } from "./cost-tracking";
import { getSystemSetting } from "./discovery";

// ============================================================
// Types
// ============================================================

export interface ScrapeResult {
  url: string;
  title: string;
  content: string;
  source: "jina" | "firecrawl";
}

// ============================================================
// Jina Reader (Free — no API key required)
// https://r.jina.ai/{url} returns markdown content
// ============================================================

async function scrapeWithJina(url: string): Promise<ScrapeResult> {
  const jinaUrl = `https://r.jina.ai/${url}`;

  const headers: Record<string, string> = {
    Accept: "text/plain",
  };

  // Optional: use Jina API key for higher rate limits
  const jinaApiKey = await getSystemSetting("jinaApiKey");
  if (jinaApiKey) {
    headers["Authorization"] = `Bearer ${jinaApiKey}`;
  }

  const response = await fetch(jinaUrl, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(8000), // 8s timeout — fail fast
  });

  if (!response.ok) {
    throw new Error(`Jina Reader error (${response.status}): ${response.statusText}`);
  }

  const content = await response.text();

  // Extract title from first markdown heading if present
  const titleMatch = content.match(/^#\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim() : url;

  void trackUsage({
    serperQueries: 0,
    estimatedCostCents: 0, // Jina Reader is free
  });

  return {
    url,
    title,
    content: content.slice(0, 15000), // Cap at 15k chars to avoid token bloat
    source: "jina",
  };
}

// ============================================================
// Firecrawl (Optional — requires API key, better extraction)
// ============================================================

async function scrapeWithFirecrawl(
  url: string,
  apiKey: string
): Promise<ScrapeResult> {
  const response = await fetch("https://api.firecrawl.dev/v1/scrape", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      url,
      formats: ["markdown"],
    }),
    signal: AbortSignal.timeout(15000), // 15s timeout for Firecrawl
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Firecrawl error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const markdown = data.data?.markdown || "";
  const title = data.data?.metadata?.title || url;

  void trackUsage({
    estimatedCostCents: 1, // ~$0.01 per scrape
  });

  return {
    url,
    title,
    content: markdown.slice(0, 15000),
    source: "firecrawl",
  };
}

// ============================================================
// Public API
// ============================================================

/**
 * Scrape a URL and return its content as markdown.
 * Uses Firecrawl if API key is configured, otherwise falls back to Jina Reader.
 */
export async function scrapeUrl(url: string): Promise<ScrapeResult> {
  const firecrawlApiKey = await getSystemSetting("firecrawlApiKey");

  if (firecrawlApiKey) {
    try {
      return await scrapeWithFirecrawl(url, firecrawlApiKey);
    } catch (err) {
      console.error("Firecrawl failed, falling back to Jina:", err);
      // Fall through to Jina
    }
  }

  return await scrapeWithJina(url);
}

/**
 * Scrape a company's website for enrichment data.
 * Scrapes the main page, about page, and contact page in parallel —
 * the about/contact pages are where small businesses list the owner's
 * name and a contact email.
 */
export async function scrapeCompanyWebsite(
  domain: string
): Promise<ScrapeResult[]> {
  const results: ScrapeResult[] = [];
  const baseUrl = domain.startsWith("http") ? domain : `https://${domain}`;

  // Scrape main + about + contact pages in parallel
  const [mainResult, aboutResult, contactResult] = await Promise.allSettled([
    scrapeUrl(baseUrl),
    scrapeUrl(`${baseUrl}/about`),
    scrapeUrl(`${baseUrl}/contact`),
  ]);

  if (mainResult.status === "fulfilled") {
    results.push(mainResult.value);
  } else {
    console.error(`Failed to scrape ${baseUrl}:`, mainResult.reason);
  }

  if (aboutResult.status === "fulfilled" && aboutResult.value.content.length > 200) {
    results.push(aboutResult.value);
  }

  if (contactResult.status === "fulfilled" && contactResult.value.content.length > 100) {
    results.push(contactResult.value);
  }

  return results;
}

/**
 * Scrape a company's careers/jobs page for trigger event data.
 * Only tries /careers to keep enrichment fast.
 */
export async function scrapeCareerPage(
  domain: string
): Promise<ScrapeResult | null> {
  const baseUrl = domain.startsWith("http") ? domain : `https://${domain}`;

  try {
    const result = await scrapeUrl(`${baseUrl}/careers`);
    if (result.content.length > 200) {
      return result;
    }
  } catch {
    // Career page may not exist — that's fine
  }

  return null;
}
