// ============================================================
// Serper Web Search Service
// https://serper.dev/
// ============================================================

import { trackUsage } from "./cost-tracking";
import { prisma } from "@/lib/prisma";

const SERPER_API_URL = "https://google.serper.dev/search";

export interface SerperSearchResult {
  title: string;
  link: string;
  snippet: string;
  position: number;
  date?: string;
}

export interface SerperSearchResponse {
  searchParameters: {
    q: string;
    type: string;
    num: number;
  };
  organic: SerperSearchResult[];
  knowledgeGraph?: {
    title: string;
    type: string;
    description?: string;
    website?: string;
    attributes?: Record<string, string>;
  };
  answerBox?: {
    title: string;
    answer: string;
    snippet: string;
  };
  peopleAlsoAsk?: Array<{
    question: string;
    snippet: string;
  }>;
}

export interface SearchWebOptions {
  query: string;
  num?: number;
  type?: "search" | "news" | "images";
  tbs?: string; // Time-based search filter (e.g., "qdr:m" for past month)
  gl?: string; // Country code (e.g., "us")
  hl?: string; // Language (e.g., "en")
}

/**
 * Search the web using Serper (Google Search API).
 *
 * Requires SERPER_API_KEY environment variable to be set.
 */
export async function searchWeb(
  options: SearchWebOptions
): Promise<SerperSearchResponse> {
  const apiKey =
    process.env.SERPER_API_KEY?.trim() ||
    (await prisma.systemSetting.findUnique({
      where: { key: "serperApiKey" },
      select: { value: true },
    }))?.value?.trim();

  if (!apiKey) {
    throw new Error("Serper API key not configured (set SERPER_API_KEY or system setting serperApiKey)");
  }

  const { query, num = 10, type = "search", tbs, gl, hl } = options;

  const body: Record<string, unknown> = {
    q: query,
    num,
  };

  if (tbs) body.tbs = tbs;
  if (gl) body.gl = gl;
  if (hl) body.hl = hl;

  const url = type === "news"
    ? "https://google.serper.dev/news"
    : type === "images"
      ? "https://google.serper.dev/images"
      : SERPER_API_URL;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "X-API-KEY": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Serper API error (${response.status}): ${errorText}`
    );
  }

  const data = (await response.json()) as SerperSearchResponse;

  // Track Serper usage
  void trackUsage({
    serperQueries: 1,
    estimatedCostCents: 1,
  });

  return data;
}

/**
 * Search for company information.
 * Convenience wrapper around searchWeb for company-focused queries.
 */
export async function searchCompany(
  companyName: string,
  domain?: string
): Promise<SerperSearchResponse> {
  const query = domain
    ? `"${companyName}" site:${domain} OR "${companyName}" company`
    : `"${companyName}" company`;

  return searchWeb({ query, num: 10 });
}

/**
 * Search for recent news about a company.
 */
export async function searchCompanyNews(
  companyName: string,
  options?: { num?: number; timeRange?: string }
): Promise<SerperSearchResponse> {
  return searchWeb({
    query: `"${companyName}"`,
    num: options?.num || 10,
    type: "news",
    tbs: options?.timeRange || "qdr:m", // Default: past month
  });
}

/**
 * Search for trigger events (funding, hiring, etc.).
 */
export async function searchTriggerEvents(
  queries: string[],
  options?: { num?: number; timeRange?: string }
): Promise<Array<{ query: string; results: SerperSearchResponse }>> {
  const results: Array<{ query: string; results: SerperSearchResponse }> = [];

  for (const query of queries) {
    try {
      const response = await searchWeb({
        query,
        num: options?.num || 10,
        type: "news",
        tbs: options?.timeRange || "qdr:w", // Default: past week
      });
      results.push({ query, results: response });
    } catch (error) {
      console.error(`Serper search failed for query "${query}":`, error);
      // Continue with other queries even if one fails
    }
  }

  return results;
}
