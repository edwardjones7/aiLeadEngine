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
    // A hung search must fail the one query, never wedge a pipeline run.
    signal: AbortSignal.timeout(15_000),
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

// ============================================================
// Google Places (Serper) — Maps-grade discovery without Apify
// ============================================================
// A Serper Places credit buys ~10 places carrying the exact ICP scoring
// signals (rating, review count, website, phone, category) — roughly
// two orders of magnitude cheaper than the Apify Google Maps actor.

export interface SerperPlace {
  position?: number;
  title?: string;
  address?: string;
  rating?: number;
  ratingCount?: number;
  category?: string;
  phoneNumber?: string;
  website?: string;
  cid?: string;
  placeId?: string;
}

/**
 * Search Google Places via Serper. Returns the raw places for one query/page.
 */
export async function searchPlaces(options: {
  query: string;
  location?: string;
  page?: number;
}): Promise<SerperPlace[]> {
  const apiKey =
    process.env.SERPER_API_KEY?.trim() ||
    (await prisma.systemSetting.findUnique({
      where: { key: "serperApiKey" },
      select: { value: true },
    }))?.value?.trim();

  if (!apiKey) {
    throw new Error("Serper API key not configured (set SERPER_API_KEY or system setting serperApiKey)");
  }

  const body: Record<string, unknown> = {
    q: options.query,
    gl: "us",
    hl: "en",
  };
  if (options.location) body.location = options.location;
  if (options.page && options.page > 1) body.page = options.page;

  const response = await fetch("https://google.serper.dev/places", {
    method: "POST",
    headers: {
      "X-API-KEY": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    // A hung search must fail the one query, never wedge a pipeline run.
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Serper Places API error (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as { places?: SerperPlace[] };

  void trackUsage({
    serperQueries: 1,
    estimatedCostCents: 1,
  });

  return data.places ?? [];
}

/**
 * Maps a Serper place into the Google-Maps-actor dataset shape that
 * createLeadsFromApifyDatasetItems already parses (placeId/totalScore/
 * reviewsCount/categoryName field names), so the ingest, exclusion
 * guards, and dedup downstream stay identical across both sources.
 */
export function placeToMapsDatasetItem(place: SerperPlace): Record<string, unknown> {
  // Address shape: "123 Main St, Blackwood, NJ 08012" → city + 2-letter state.
  const parts = (place.address || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const city = parts.length >= 2 ? parts[parts.length - 2] : null;
  const stateMatch =
    parts.length > 0 ? /^[A-Z]{2}(?=\s|$)/.exec(parts[parts.length - 1]) : null;

  return {
    placeId: place.placeId || place.cid || null,
    title: place.title || null,
    totalScore: place.rating ?? null,
    reviewsCount: place.ratingCount ?? null,
    categoryName: place.category || null,
    website: place.website || null,
    phone: place.phoneNumber || null,
    address: place.address || null,
    city,
    state: stateMatch ? stateMatch[0] : null,
  };
}

/**
 * Sweeps Serper Places across an ICP's verticals within its first target
 * locations until enough unique places are collected. Locations are searched
 * in ICP order (tier-1 first); `page` rotates across runs so repeat sweeps
 * surface new businesses instead of re-fetching page one forever.
 */
export async function discoverPlacesForIcp(options: {
  verticals: string[];
  locations: string[];
  targetCount: number;
  page?: number;
  maxQueries?: number;
  onLog?: (message: string) => void;
}): Promise<Record<string, unknown>[]> {
  const verticals = options.verticals.length > 0 ? options.verticals : ["home services"];
  const locations = options.locations.length > 0 ? options.locations : ["United States"];
  const page = Math.max(1, options.page ?? 1);
  // Headroom: downstream drops excluded categories and duplicates.
  const wanted = options.targetCount * 2;
  const maxQueries = options.maxQueries ?? 40;

  const items: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let queries = 0;

  outer: for (const location of locations) {
    for (const vertical of verticals) {
      if (items.length >= wanted || queries >= maxQueries) break outer;
      queries++;

      let places: SerperPlace[];
      try {
        places = await searchPlaces({
          query: vertical,
          location: `${location}, United States`,
          page,
        });
      } catch (error) {
        options.onLog?.(
          `Places search failed for "${vertical}" in ${location}: ${
            error instanceof Error ? error.message : "unknown error"
          }`
        );
        continue;
      }

      let added = 0;
      for (const place of places) {
        if (!place.title) continue;
        const key = (place.placeId || place.cid || `${place.title}|${place.address || ""}`)
          .toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(placeToMapsDatasetItem(place));
        added++;
      }
      options.onLog?.(
        `Places: "${vertical}" in ${location} (page ${page}) — ${places.length} results, ${added} new`
      );
    }
  }

  return items;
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
