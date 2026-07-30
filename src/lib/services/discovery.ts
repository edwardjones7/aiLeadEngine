// ============================================================
// Lead Discovery Pipeline
// Searches Apollo for ICP-matching leads, scores with Claude,
// and enriches qualified leads via Serper + Claude.
// ============================================================

import { prisma } from "@/lib/prisma";
import {
  searchPeople,
  enrichPersonById,
  apolloPersonToLead,
  type ApolloPerson,
  type ApolloSearchResult,
  type ApolloPersonSearchParams,
} from "./apollo";
import { trackUsage, estimateCostCents } from "./cost-tracking";
import {
  gatherMultiSourceData,
  formatForClaudeAnalysis,
  type EnrichmentFeatures,
} from "./enrichment-provider";
import { parseApifyAgentIds, runApifyAgent } from "./apify";
import { discoverPlacesForIcp } from "./serper";
import {
  hasAnySourceData,
  hasMeaningfulEnrichmentContent,
  sanitizeEnrichmentText,
  sanitizeStructuredArray,
} from "./enrichment-quality";

// ============================================================
// Types
// ============================================================

interface DiscoveryOptions {
  icpId?: string;
  maxLeads?: number;
  userId: string;
  jobId: string;
  enrichmentFeatures?: Partial<EnrichmentFeatures>;
  apifyDiscoveryEnabled?: boolean;
  apifyDiscoveryActorId?: string | null;
}

interface LogEntry {
  ts: string;
  msg: string;
  type: "info" | "success" | "error" | "warn";
}

interface DiscoveryProgress {
  phase: "SEARCHING" | "DEDUPLICATING" | "SCORING" | "ENRICHING" | "COMPLETE" | "FAILED";
  searched: number;
  deduplicated: number;
  created: number;
  scored: number;
  qualified: number;
  enriched: number;
  errors: Array<{ leadId?: string; phase: string; message: string }>;
  logs: LogEntry[];
}

export interface DiscoveryResult {
  jobId: string;
  totalSearched: number;
  totalCreated: number;
  totalScored: number;
  totalQualified: number;
  totalDisqualified: number;
  totalEnriched: number;
  errors: Array<{ leadId?: string; phase: string; message: string }>;
  durationMs: number;
}

// ============================================================
// Logging Helper
// ============================================================

function addLog(
  progress: DiscoveryProgress,
  msg: string,
  type: LogEntry["type"] = "info"
): void {
  progress.logs.push({ ts: new Date().toISOString(), msg, type });
}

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

// ============================================================
// Apollo Size Range Mapping
// ============================================================

const APOLLO_SIZE_RANGES = [
  { min: 1, max: 10, label: "1,10" },
  { min: 11, max: 50, label: "11,50" },
  { min: 51, max: 200, label: "51,200" },
  { min: 201, max: 500, label: "201,500" },
  { min: 501, max: 1000, label: "501,1000" },
  { min: 1001, max: 5000, label: "1001,5000" },
  { min: 5001, max: 10000, label: "5001,10000" },
];

function companySizeToApolloRanges(
  min?: number | null,
  max?: number | null
): string[] {
  if (!min && !max) return [];
  const effectiveMin = min || 1;
  const effectiveMax = max || 10000;
  return APOLLO_SIZE_RANGES
    .filter((r) => r.max >= effectiveMin && r.min <= effectiveMax)
    .map((r) => r.label);
}

// ============================================================
// ICP → Apollo Parameter Mapping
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

export function mapIcpToApolloParams(icp: IcpRecord): ApolloPersonSearchParams {
  // If ICP has explicit Apollo search params override, use those
  if (icp.apolloSearchParams) {
    try {
      return JSON.parse(icp.apolloSearchParams) as ApolloPersonSearchParams;
    } catch {
      // Fall through to build from fields
    }
  }

  const params: ApolloPersonSearchParams = {};

  const titles = safeParseArray(icp.targetTitles);
  if (titles.length) params.person_titles = titles;

  const seniority = safeParseArray(icp.targetSeniority);
  if (seniority.length) {
    // Apollo expects lowercase with underscores: "vp", "director", "c_suite", "owner", "manager"
    params.person_seniorities = seniority.map((s) =>
      s.toLowerCase().replace(/[-\s]+/g, "_")
    );
  }

  const industries = safeParseArray(icp.targetIndustries);
  if (industries.length) params.q_organization_keyword_tags = industries;

  const locations = icp.targetLocations ? safeParseArray(icp.targetLocations) : [];
  if (locations.length) params.person_locations = locations;

  const sizeRanges = companySizeToApolloRanges(icp.companySizeMin, icp.companySizeMax);
  if (sizeRanges.length) params.organization_num_employees_ranges = sizeRanges;

  return params;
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
// API Key Helpers (reads from SystemSettings like existing routes)
// ============================================================

export async function getSystemSetting(key: string): Promise<string | null> {
  const setting = await prisma.systemSetting.findUnique({ where: { key } });
  const dbValue = setting?.value?.trim() || null;

  const envKeyMap: Record<string, string> = {
    anthropicApiKey: "ANTHROPIC_API_KEY",
    geminiApiKey: "GEMINI_API_KEY",
    serperApiKey: "SERPER_API_KEY",
    apolloApiKey: "APOLLO_API_KEY",
    firecrawlApiKey: "FIRECRAWL_API_KEY",
    jinaApiKey: "JINA_API_KEY",
    closeApiKey: "CLOSE_API_KEY",
    apifyApiKey: "APIFY_API_TOKEN",
    outreachSheetWebhookUrl: "OUTREACH_SHEET_WEBHOOK_URL",
    outreachSheetSecret: "OUTREACH_SHEET_SECRET",
    portalApiSecret: "PORTAL_API_SECRET",
  };

  const envKey = envKeyMap[key];
  const envValue = envKey ? process.env[envKey]?.trim() || null : null;
  const isSecret = /apikey|token|secret|password/i.test(key);
  const isMasked = (value: string | null) => !!value && /^\*{3,}/.test(value);

  if (!isSecret) {
    return dbValue || envValue || null;
  }

  // Secret settings can be masked in DB UI (e.g., "***a7a3"), which is not usable.
  // Prefer a real DB value, otherwise fall back to environment variable.
  if (dbValue && !isMasked(dbValue)) return dbValue;
  if (envValue && !isMasked(envValue)) return envValue;

  return null;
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

// ============================================================
// Google Maps (Apify) discovery support
// ============================================================

// The Apify "Google Maps Scraper" actor (compass/crawler-google-places,
// id nwua9Gu5YrADL7ZDj). Recognized by id or slug so we can send it a
// Maps-shaped input instead of the generic person-search input.
const GOOGLE_MAPS_ACTOR_HINTS = [
  "nwua9gu5yradl7zdj",
  "crawler-google-places",
  "google-places",
  "google-maps",
  "compass/",
];

export function isGoogleMapsActor(actorRef: string): boolean {
  const ref = actorRef.trim().toLowerCase();
  return GOOGLE_MAPS_ACTOR_HINTS.some((hint) => ref.includes(hint));
}

/**
 * Builds input for the Apify Google Maps Scraper from an ICP.
 * Verticals (targetIndustries) become search terms; the first target
 * location becomes the locationQuery. Place count is capped to `remaining`.
 */
export function buildGoogleMapsActorInput(
  icp: { targetIndustries: string; targetLocations: string | null },
  remaining: number
): Record<string, unknown> {
  const verticals = safeParseArray(icp.targetIndustries);
  const searchTerms = verticals.length > 0 ? verticals : ["home services"];

  const locations = icp.targetLocations ? safeParseArray(icp.targetLocations) : [];
  const locationQuery = locations.length > 0 ? `${locations[0]}, United States` : "United States";

  // Spread the remaining budget across the search terms.
  const perSearch = Math.max(1, Math.ceil(remaining / searchTerms.length));

  return {
    searchStringsArray: searchTerms,
    locationQuery,
    maxCrawledPlacesPerSearch: perSearch,
    language: "en",
    // Skip places that are permanently/temporarily closed.
    skipClosedPlaces: true,
  };
}

// ============================================================
// Facebook Ads Library (Apify) discovery support
// ============================================================
// Recommended actor: curious_coder/facebook-ads-library-scraper
// (alt: apify/facebook-ads-scraper). Finds businesses running ACTIVE ads —
// the highest-intent segment ("already paying for clicks").
const FACEBOOK_ADS_ACTOR_HINTS = [
  "facebook-ads-library",
  "facebook-ad-library",
  "facebook-ads-scraper",
  "fb-ads",
  "ads-library",
  "curious_coder/facebook",
];

export function isFacebookAdsActor(actorRef: string): boolean {
  const ref = actorRef.trim().toLowerCase();
  return FACEBOOK_ADS_ACTOR_HINTS.some((hint) => ref.includes(hint));
}

/**
 * Builds input for an Apify Facebook Ads Library scraper from an ICP.
 * Verticals become search terms (biased to the target region), country US,
 * active ads only. Returns more items than `remaining` since one advertiser
 * usually has many ads (deduped to one lead downstream).
 */
export function buildFacebookAdsActorInput(
  icp: { targetIndustries: string; targetLocations: string | null },
  remaining: number
): Record<string, unknown> {
  const verticals = safeParseArray(icp.targetIndustries);
  const baseTerms = verticals.length > 0 ? verticals : ["home services"];
  const locations = icp.targetLocations ? safeParseArray(icp.targetLocations) : [];
  const region = locations.length > 0 ? locations[0] : "";
  const searchTerms = region ? baseTerms.map((t) => `${t} ${region}`) : baseTerms;

  // curious_coder/facebook-ads-library-scraper takes Ads Library SEARCH URLs
  // (input.urls), not raw keywords. Build one active-ads search URL per term.
  const urls = searchTerms.map((term) => ({
    url: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&q=${encodeURIComponent(
      term
    )}&search_type=keyword_exact_phrase&media_type=all`,
    method: "GET",
  }));

  // Pull extra ads — many ads per advertiser collapse to one lead after dedup.
  const count = Math.max(20, remaining * 3);

  return {
    urls,
    count,
  };
}

function normalizeDomain(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    return new URL(normalized).hostname.replace(/^www\./i, "") || null;
  } catch {
    const withoutProtocol = trimmed
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split("/")[0]
      .trim();
    return withoutProtocol || null;
  }
}

interface ClaudeApiResponse {
  text: string;
  usage: { input_tokens: number; output_tokens: number };
}

async function callClaudeApi(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userMessage: string,
  maxTokens: number = 4096
): Promise<ClaudeApiResponse> {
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

  // Track Claude usage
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

// ============================================================
// Deduplication
// ============================================================

export async function deduplicateResults(
  people: ApolloPerson[]
): Promise<ApolloPerson[]> {
  const apolloIds = people.map((p) => p.id).filter(Boolean);
  const emails = people
    .map((p) => p.email)
    .filter((e): e is string => !!e);

  const existingLeads = await prisma.lead.findMany({
    where: {
      OR: [
        ...(apolloIds.length > 0 ? [{ apolloPersonId: { in: apolloIds } }] : []),
        ...(emails.length > 0 ? [{ email: { in: emails } }] : []),
      ],
    },
    select: { apolloPersonId: true, email: true },
  });

  const existingApolloIds = new Set(
    existingLeads.map((l) => l.apolloPersonId).filter(Boolean)
  );
  const existingEmails = new Set(
    existingLeads.map((l) => l.email?.toLowerCase()).filter(Boolean)
  );

  return people.filter((p) => {
    if (existingApolloIds.has(p.id)) return false;
    if (p.email && existingEmails.has(p.email.toLowerCase())) return false;
    return true;
  });
}

// ============================================================
// Create Leads from Apollo Data
// ============================================================

export async function createLeads(
  people: ApolloPerson[],
  userId: string,
  batchId?: string,
  source?: string
): Promise<string[]> {
  const leadIds: string[] = [];

  for (const person of people) {
    try {
      const leadData = apolloPersonToLead(person);
      const lead = await prisma.lead.create({
        data: {
          ...leadData,
          status: "DISCOVERED",
          createdById: userId,
          ...(batchId ? { batchId } : {}),
          ...(source ? { source } : {}),
        },
      });
      leadIds.push(lead.id);
    } catch (err) {
      // Skip leads that fail to create (e.g., unique constraint on apolloPersonId)
      console.error(`Failed to create lead for ${person.name}:`, err);
    }
  }

  return leadIds;
}

interface ApifyLeadCandidate {
  firstName: string;
  lastName: string;
  companyName: string;
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
  title?: string | null;
  seniority?: string | null;
  companyDomain?: string | null;
  companyLinkedinUrl?: string | null;
  companySize?: string | null;
  industry?: string | null;
  companyLocation?: string | null;
  companyDescription?: string | null;
}

export interface ApifyLeadIngestResult {
  leadIds: string[];
  parsed: number;
  skipped: number;
  duplicates: number;
}

function getValueByPath(
  record: Record<string, unknown>,
  path: string
): unknown {
  const parts = path.split(".");
  let current: unknown = record;

  for (const part of parts) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }

  return current;
}

function pickString(
  record: Record<string, unknown>,
  paths: string[]
): string | null {
  for (const path of paths) {
    const value = getValueByPath(record, path);
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
  }
  return null;
}

function splitName(fullName: string | null): { firstName: string; lastName: string } {
  if (!fullName) return { firstName: "Unknown", lastName: "Contact" };
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "Unknown", lastName: "Contact" };
  const firstName = parts.shift() || "Unknown";
  const lastName = parts.join(" ") || "Contact";
  return { firstName, lastName };
}

// ============================================================
// Excluded-business detection (zero-token ICP guardrails)
// ============================================================
// The ICP excludes marketing agencies, lead-gen shops, SaaS, coaches,
// restaurants/cafes/bars, and ecommerce. Ad-library keyword searches
// especially surface VENDORS selling to the trades ("Stop Chasing $99
// Leads") rather than the trades themselves. Catch those deterministically
// before a lead row or a Claude scoring call is spent on them.

// Vendor-ish tokens in the business name or domain.
const EXCLUDED_NAME_RE =
  /marketing|agenc(?:y|ies)|\bseo\b|funnels?|lead[\s-]?gen\w*|\bleads?\b|lead(?:fuse|flow|hub|source|engine|machine|magnet|rocket|pros?)|consult(?:ing|ancy|ants?)|\bcoach(?:ing|es)?\b|mastermind|\bsaas\b|\bcrm\b|\bsoftware\b|web\s?design|\be-?com(?:merce)?\b|shopify|growth\s?(?:lab|hack|partners?)/i;

// Excluded Google Maps categories (agencies, software, food & drink).
const EXCLUDED_CATEGORY_RE =
  /marketing|advertis|media agency|website|web design|software|e-?commerce|internet|\brestaurant\b|\bcafe\b|coffee shop|\bbar\b|night ?club|consultant|\bcoach/i;

// Ad copy that talks to business owners instead of homeowners/car owners.
// A real detailing shop advertises "$149 ceramic special", not "leads".
const VENDOR_AD_TEXT_RE =
  /\bleads?\b|per[\s-]lead|book(?:ed)?\s+(?:more\s+)?(?:jobs|appointments|calls|estimates)|\bagency\b|\bmarketing\b|(?:grow|scale|10x|double)\s+your\s+(?:business|shop|company|revenue)|\broi\b|business\s+owners?|for\s+(?:contractors|roofers|plumbers|electricians|detailers|landscapers|hvac)/i;

/**
 * Returns a human-readable exclusion reason when the business is a
 * categorically-excluded ICP type (B2B vendor, agency, SaaS, food & drink),
 * or null when it looks like a legitimate prospect.
 */
export function excludedBusinessReason(input: {
  name?: string | null;
  domain?: string | null;
  category?: string | null;
  adText?: string | null;
}): string | null {
  const nameAndDomain = [input.name, input.domain].filter(Boolean).join(" ");
  if (nameAndDomain && EXCLUDED_NAME_RE.test(nameAndDomain)) {
    return "name/domain matches an excluded category (marketing, lead-gen, SaaS, coaching, web design)";
  }
  if (input.category && EXCLUDED_CATEGORY_RE.test(input.category)) {
    return `business category "${input.category}" is an excluded vertical`;
  }
  if (input.adText && VENDOR_AD_TEXT_RE.test(input.adText)) {
    return "ad copy targets business owners — a B2B vendor selling to the trades, not a service business";
  }
  return null;
}

/**
 * Detects an Apify Google Maps "place" item (business, not a person) and maps
 * it into a lead candidate. The business name becomes companyName; there is no
 * contact person, so the name is a placeholder. The qualifying signals (Google
 * rating, review count, website presence, category, location) are packed into
 * companyDescription so the scorer can read them — the Lead schema has no
 * dedicated columns for them yet.
 */
function candidateFromGoogleMapsPlace(
  record: Record<string, unknown>
): ApifyLeadCandidate | null {
  const isPlace =
    record.placeId != null ||
    record.place_id != null ||
    record.categoryName != null ||
    record.totalScore != null ||
    record.reviewsCount != null;
  if (!isPlace) return null;

  const businessName = pickString(record, ["title", "name", "businessName", "company"]);
  if (!businessName) return null;

  const website = pickString(record, ["website", "url", "domain"]);
  const websiteDomain =
    website && !/google\.com\/maps/i.test(website) ? normalizeDomain(website) : null;
  const category = pickString(record, ["categoryName", "category"]);
  const city = pickString(record, ["city", "locality"]);
  const state = pickString(record, ["state", "region", "administrativeArea"]);
  const ratingRaw = pickString(record, ["totalScore", "rating", "stars"]);
  const reviewsRaw = pickString(record, ["reviewsCount", "reviews", "userRatingCount"]);

  const locationParts = [city, state].filter(Boolean);
  const location = locationParts.length > 0 ? locationParts.join(", ") : null;
  const phone = pickString(record, ["phone", "phoneUnformatted", "phoneNumber", "phone_number"]);

  // A place with no website, phone, AND no location has no identity anchor:
  // it can't be geo-verified or contacted, and name-only research matches
  // unrelated businesses with the same name. Skip instead of wasting tokens.
  if (!websiteDomain && !phone && !location) return null;

  // Excluded ICP category (agency, software, food & drink) — skip outright.
  if (excludedBusinessReason({ name: businessName, domain: websiteDomain, category })) {
    return null;
  }

  // Human-readable signal line the Claude scorer reads off companyDescription.
  const descParts = [
    ratingRaw ? `Google rating: ${ratingRaw}★` : "Google rating: unknown",
    reviewsRaw ? `${reviewsRaw} reviews` : "review count unknown",
    websiteDomain ? `Website: ${websiteDomain}` : "Website: NONE (no site listed)",
    category ? `Category: ${category}` : null,
    location ? `Location: ${location}` : null,
  ].filter(Boolean);

  return {
    // No contact person on a Maps place — use the business name as the
    // display name until enrichment backfills the real owner.
    firstName: businessName,
    lastName: "",
    companyName: businessName,
    email: null,
    phone,
    linkedinUrl: null,
    title: "Owner",
    seniority: "Owner",
    companyDomain: websiteDomain,
    companyLinkedinUrl: null,
    companySize: null,
    industry: category,
    companyLocation: location,
    companyDescription: descParts.join(" · "),
  };
}

/**
 * Detects an Apify Facebook Ads Library item (one ad by an advertiser) and maps
 * it into a lead candidate. The advertiser (page) becomes the company; the ad's
 * landing link becomes the website to assess. "Running Meta ads (ACTIVE)" plus
 * the landing signal are packed into companyDescription so the scorer reads the
 * buying intent + site gap. Many ads per advertiser dedupe to one lead.
 */
function candidateFromFacebookAd(
  record: Record<string, unknown>
): ApifyLeadCandidate | null {
  const snapshot =
    record.snapshot && typeof record.snapshot === "object"
      ? (record.snapshot as Record<string, unknown>)
      : record;

  const isAd =
    record.pageName != null ||
    record.page_name != null ||
    record.adArchiveID != null ||
    record.ad_archive_id != null ||
    record.adArchiveId != null ||
    snapshot.page_name != null;
  if (!isAd) return null;

  const advertiser = pickString(record, ["pageName", "page_name", "advertiserName"]) ||
    pickString(snapshot, ["page_name", "pageName"]);
  if (!advertiser) return null;

  // Landing page the ad points to — the site to assess (or a social page = no site).
  const linkRaw =
    pickString(snapshot, ["linkUrl", "link_url", "caption", "link"]) ||
    pickString(record, ["linkUrl", "link_url", "url"]);
  const isSocialOnly =
    !linkRaw ||
    /facebook\.com|instagram\.com|fb\.me|fb\.com|l\.facebook/i.test(linkRaw);
  const websiteDomain = isSocialOnly ? null : normalizeDomain(linkRaw);

  const adText =
    pickString(snapshot, ["body", "adText", "text", "title", "caption"]) ||
    pickString(record, ["adText", "text"]);

  const phone =
    pickString(record, ["phone", "phoneNumber"]) ||
    pickString(snapshot, ["phone", "phoneNumber", "phone_number"]);

  // Ad Library items carry no location, so without a landing-page domain or a
  // phone number there is no identity anchor at all — the advertiser can't be
  // geo-verified, researched, or contacted. Skip instead of wasting tokens on
  // a page name that matches unrelated businesses (e.g. generic trade names).
  if (!websiteDomain && !phone) return null;

  // Keyword searches in the Ad Library surface vendors selling TO the trades
  // (lead-gen, marketing agencies, SaaS). Their name, landing domain, or ad
  // copy gives them away — skip before a lead row is created.
  if (excludedBusinessReason({ name: advertiser, domain: websiteDomain || linkRaw, adText })) {
    return null;
  }

  const descParts = [
    "Running Meta ads (ACTIVE)",
    websiteDomain
      ? `Landing: ${websiteDomain}`
      : "Landing: Facebook/social page only — no website",
    adText ? `Ad: ${adText.slice(0, 200)}` : null,
  ].filter(Boolean);

  return {
    // No contact person on an Ad Library item — use the advertiser name as
    // the display name until enrichment backfills the real owner.
    firstName: advertiser,
    lastName: "",
    companyName: advertiser,
    email: null,
    phone,
    linkedinUrl: null,
    title: "Owner",
    seniority: "Owner",
    companyDomain: websiteDomain,
    companyLinkedinUrl: null,
    companySize: null,
    industry: null,
    companyLocation: null,
    companyDescription: descParts.join(" · "),
  };
}

function candidateFromApifyItem(item: unknown): ApifyLeadCandidate | null {
  if (!item || typeof item !== "object") return null;
  const record = item as Record<string, unknown>;

  // Google Maps places are business-shaped, not person-shaped — handle first.
  const placeCandidate = candidateFromGoogleMapsPlace(record);
  if (placeCandidate) return placeCandidate;

  // Facebook Ads Library items (advertiser running ads).
  const adCandidate = candidateFromFacebookAd(record);
  if (adCandidate) return adCandidate;

  const firstNameRaw = pickString(record, [
    "firstName",
    "first_name",
    "givenName",
    "given_name",
  ]);
  const lastNameRaw = pickString(record, [
    "lastName",
    "last_name",
    "surname",
    "familyName",
    "family_name",
  ]);
  const fullName = pickString(record, [
    "name",
    "fullName",
    "full_name",
    "profileName",
    "profile_name",
  ]);
  const split = splitName(fullName);

  // When the item carries no usable person name, fall back to the company
  // name as the display name rather than "Unknown Contact".
  const hasRealName = Boolean(firstNameRaw || lastNameRaw || fullName);
  const firstName = firstNameRaw || split.firstName;
  const lastName = lastNameRaw || split.lastName;

  const companyName =
    pickString(record, [
      "companyName",
      "company_name",
      "company.name",
      "organization",
      "organizationName",
      "organization_name",
      "company",
      "employer",
    ]) ||
    normalizeDomain(
      pickString(record, [
        "companyDomain",
        "company_domain",
        "domain",
        "website",
        "companyWebsite",
        "companyUrl",
        "company.url",
      ])
    );

  if (!companyName) return null;

  const linkedinCandidate = pickString(record, [
    "linkedinUrl",
    "linkedin_url",
    "linkedin",
    "profileUrl",
    "profile_url",
    "url",
  ]);
  const linkedinUrl =
    linkedinCandidate && /linkedin\.com/i.test(linkedinCandidate)
      ? linkedinCandidate
      : null;

  return {
    firstName: hasRealName ? firstName : companyName,
    lastName: hasRealName ? lastName : "",
    companyName,
    email: pickString(record, [
      "email",
      "workEmail",
      "work_email",
      "businessEmail",
      "professionalEmail",
    ]),
    phone: pickString(record, [
      "phone",
      "phoneNumber",
      "phone_number",
      "mobile",
      "mobilePhone",
    ]),
    linkedinUrl,
    title: pickString(record, ["title", "jobTitle", "job_title", "position"]),
    seniority: pickString(record, ["seniority", "jobSeniority", "job_seniority"]),
    companyDomain: normalizeDomain(
      pickString(record, [
        "companyDomain",
        "company_domain",
        "domain",
        "website",
        "companyWebsite",
        "companyUrl",
        "company.url",
      ])
    ),
    companyLinkedinUrl: pickString(record, [
      "companyLinkedinUrl",
      "company_linkedin_url",
      "company.linkedinUrl",
      "company.linkedin_url",
    ]),
    companySize: pickString(record, [
      "companySize",
      "company_size",
      "employeeCount",
      "employee_count",
      "company.employeeCount",
    ]),
    industry: pickString(record, ["industry", "companyIndustry", "company.industry"]),
    companyLocation: pickString(record, [
      "companyLocation",
      "company_location",
      "location",
      "company.location",
    ]),
    companyDescription: pickString(record, [
      "companyDescription",
      "company_description",
      "company.description",
      "description",
      "about",
    ]),
  };
}

export async function createLeadsFromApifyDatasetItems(
  datasetItems: unknown[],
  userId: string,
  options?: {
    batchId?: string;
    maxToCreate?: number;
    source?: string;
    /**
     * Relevance gate: when set (e.g. Facebook Ads Library results, which are
     * fuzzy-matched), a candidate must mention one of these vertical keywords
     * in its name/industry/description/domain or it is dropped BEFORE a lead
     * row is created or any scoring tokens are spent.
     */
    requireKeywords?: string[];
  }
): Promise<ApifyLeadIngestResult> {
  let parsedCandidates = datasetItems
    .map((item) => candidateFromApifyItem(item))
    .filter((candidate): candidate is ApifyLeadCandidate => Boolean(candidate));

  const keywords = (options?.requireKeywords ?? [])
    .flatMap((k) => {
      const phrase = k.toLowerCase().trim();
      // Match the full phrase or any meaningful word of it ("auto detailing"
      // → also "detailing"); short generic words like "auto" are skipped.
      const words = phrase.split(/\s+/).filter((w) => w.length >= 5);
      return [phrase, ...words];
    })
    .filter(Boolean);
  if (keywords.length > 0) {
    parsedCandidates = parsedCandidates.filter((candidate) => {
      const haystack = [
        candidate.companyName,
        candidate.industry,
        candidate.companyDescription,
        candidate.companyDomain,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return keywords.some((k) => haystack.includes(k));
    });
  }

  if (parsedCandidates.length === 0) {
    return { leadIds: [], parsed: 0, skipped: datasetItems.length, duplicates: 0 };
  }

  const deduped: ApifyLeadCandidate[] = [];
  const seen = new Set<string>();
  for (const candidate of parsedCandidates) {
    const key =
      candidate.email?.toLowerCase() ||
      candidate.linkedinUrl?.toLowerCase() ||
      `${candidate.firstName.toLowerCase()}|${candidate.lastName.toLowerCase()}|${candidate.companyName.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(candidate);
  }

  const limit = options?.maxToCreate && options.maxToCreate > 0
    ? options.maxToCreate
    : deduped.length;
  const selected = deduped.slice(0, limit);
  const emails = selected
    .map((candidate) => candidate.email?.toLowerCase().trim())
    .filter((value): value is string => Boolean(value));
  const linkedins = selected
    .map((candidate) => candidate.linkedinUrl?.toLowerCase().trim())
    .filter((value): value is string => Boolean(value));

  const domains = selected
    .map((candidate) => candidate.companyDomain?.toLowerCase().trim())
    .filter((value): value is string => Boolean(value));
  const companyNames = selected
    .map((candidate) => candidate.companyName?.toLowerCase().trim())
    .filter((value): value is string => Boolean(value));

  // Dedup against EVERY existing lead — including ones flagged
  // DO_NOT_SEARCH or WRONG_ICP — by email, LinkedIn, domain, or company
  // name. This is what makes "never pull this again" stick for
  // company-level leads that have no email or LinkedIn.
  const existing =
    emails.length === 0 &&
    linkedins.length === 0 &&
    domains.length === 0 &&
    companyNames.length === 0
      ? []
      : await prisma.lead.findMany({
          where: {
            OR: [
              ...(emails.length > 0 ? [{ email: { in: emails } }] : []),
              ...(linkedins.length > 0 ? [{ linkedinUrl: { in: linkedins } }] : []),
              ...(domains.length > 0 ? [{ companyDomain: { in: domains } }] : []),
              ...companyNames.map((name) => ({
                companyName: { equals: name, mode: "insensitive" as const },
              })),
            ],
          },
          select: { email: true, linkedinUrl: true, companyDomain: true, companyName: true },
        });
  const existingEmails = new Set(
    existing
      .map((lead) => lead.email?.toLowerCase().trim())
      .filter((value): value is string => Boolean(value))
  );
  const existingLinkedins = new Set(
    existing
      .map((lead) => lead.linkedinUrl?.toLowerCase().trim())
      .filter((value): value is string => Boolean(value))
  );
  const existingDomains = new Set(
    existing
      .map((lead) => lead.companyDomain?.toLowerCase().trim())
      .filter((value): value is string => Boolean(value))
  );
  const existingNames = new Set(
    existing
      .map((lead) => lead.companyName?.toLowerCase().trim())
      .filter((value): value is string => Boolean(value))
  );

  const leadIds: string[] = [];
  let duplicates = 0;
  for (const candidate of selected) {
    const candidateEmail = candidate.email?.toLowerCase().trim();
    const candidateLinkedin = candidate.linkedinUrl?.toLowerCase().trim();
    const candidateDomain = candidate.companyDomain?.toLowerCase().trim();
    const candidateName = candidate.companyName?.toLowerCase().trim();
    if (
      (candidateEmail && existingEmails.has(candidateEmail)) ||
      (candidateLinkedin && existingLinkedins.has(candidateLinkedin)) ||
      (candidateDomain && existingDomains.has(candidateDomain)) ||
      (candidateName && existingNames.has(candidateName))
    ) {
      duplicates++;
      continue;
    }

    try {
      const lead = await prisma.lead.create({
        data: {
          firstName: candidate.firstName,
          lastName: candidate.lastName,
          email: candidate.email || null,
          phone: candidate.phone || null,
          linkedinUrl: candidate.linkedinUrl || null,
          title: candidate.title || null,
          seniority: candidate.seniority || null,
          companyName: candidate.companyName,
          companyDomain: candidate.companyDomain || null,
          companyLinkedinUrl: candidate.companyLinkedinUrl || null,
          companySize: candidate.companySize || null,
          industry: candidate.industry || null,
          companyLocation: candidate.companyLocation || null,
          companyDescription: candidate.companyDescription || null,
          status: "DISCOVERED",
          source: options?.source || "APIFY_ACTOR",
          createdById: userId,
          ...(options?.batchId ? { batchId: options.batchId } : {}),
        },
      });
      leadIds.push(lead.id);
      if (candidateEmail) existingEmails.add(candidateEmail);
      if (candidateLinkedin) existingLinkedins.add(candidateLinkedin);
      if (candidateDomain) existingDomains.add(candidateDomain);
      if (candidateName) existingNames.add(candidateName);
    } catch {
      // Skip malformed/duplicate rows without failing the whole run.
      duplicates++;
    }
  }

  return {
    leadIds,
    parsed: parsedCandidates.length,
    duplicates,
    skipped: Math.max(datasetItems.length - parsedCandidates.length, 0),
  };
}

// ============================================================
// Score a Single Lead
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
    // Reset status so lead can be manually retried
    await prisma.lead
      .update({ where: { id: leadId }, data: { status: "DISCOVERED" } })
      .catch(() => {});
    throw error;
  }
}

// ============================================================
// Enrich a Single Lead (mirrors enrich/route.ts pattern)
// ============================================================

export async function enrichSingleLead(
  leadId: string,
  userId: string,
  serperApiKey: string,
  anthropicApiKey: string,
  claudeModel: string,
  features?: Partial<EnrichmentFeatures>
): Promise<{ ambiguous: boolean }> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw new Error(`Lead ${leadId} not found`);

  await prisma.lead.update({
    where: { id: leadId },
    data: { status: "ENRICHING" },
  });

  try {
    // Gather data from all sources in parallel (search + scraping + social)
    // In bulk/pipeline mode, scraping & social are disabled for speed
    const multiSourceData = await gatherMultiSourceData(
      {
        firstName: lead.firstName,
        lastName: lead.lastName,
        companyName: lead.companyName,
        companyDomain: lead.companyDomain,
        linkedinUrl: lead.linkedinUrl,
        title: lead.title,
        industry: lead.industry,
        companyLocation: lead.companyLocation,
      },
      serperApiKey,
      features
    );

    if (!hasAnySourceData(multiSourceData)) {
      throw new Error(
        "No enrichment source data was found for this lead (search/scraping/social returned empty)."
      );
    }

    // Store raw enrichment data for audit trail (batched for performance)
    const rawDataEntries: Array<{
      leadId: string;
      source: string;
      query: string;
      rawData: string;
    }> = [];

    for (const result of multiSourceData.searchResults) {
      const query = (result as Record<string, unknown>).query as string || "search";
      rawDataEntries.push({
        leadId,
        source: "serper",
        query,
        rawData: JSON.stringify(result),
      });
    }

    for (const page of multiSourceData.websiteData.pages) {
      rawDataEntries.push({
        leadId,
        source: "scraper",
        query: page.url,
        rawData: JSON.stringify({ title: page.title, content: page.content.slice(0, 5000) }),
      });
    }

    if (multiSourceData.socialData.posts.length > 0) {
      rawDataEntries.push({
        leadId,
        source: "social",
        query: `${lead.firstName} ${lead.lastName} social activity`,
        rawData: JSON.stringify(multiSourceData.socialData),
      });
    }

    if (multiSourceData.apifyData.items.length > 0) {
      rawDataEntries.push({
        leadId,
        source: "apify",
        query: multiSourceData.apifyData.runId || "apify-actor-run",
        rawData: JSON.stringify({
          runId: multiSourceData.apifyData.runId,
          status: multiSourceData.apifyData.status,
          items: multiSourceData.apifyData.items,
        }),
      });
    }

    // Single batch write instead of N individual writes
    if (rawDataEntries.length > 0) {
      await prisma.enrichmentRaw.createMany({ data: rawDataEntries });
    }

    // Format all source data for Claude analysis
    const researchDocument = formatForClaudeAnalysis(multiSourceData);

    const enrichPrompt = `You are a B2B sales research analyst. Analyze ALL the following research data — including web search results, scraped company website content, career page data, and social media activity — to create a comprehensive enrichment profile.

Contact: ${lead.firstName} ${lead.lastName}
Title: ${lead.title || "Unknown"}
Company: ${lead.companyName}
Domain: ${lead.companyDomain || "Unknown"}
Industry: ${lead.industry || "Unknown"}
Location: ${lead.companyLocation || "Unknown"}
Phone: ${lead.phone || "Unknown"}

RESEARCH DATA:
${researchDocument}

IDENTITY CHECK (do this FIRST): verify the research data describes ONE business that matches this lead — anchor the match on the business NAME, LOCATION, and PHONE. NOTE: the lead's "domain" turning out to be a directory, listing, or placeholder page (Facebook, Yelp, MapQuest, yellowpages, a business-directory platform, a site-builder page) is NOT an identity mismatch — it means the business has no real website of its own, which is a core pain signal; call it out and proceed normally. Return {"identityAmbiguous": true, "identityReason": "<one sentence>"} (and nothing else) ONLY when the results mix multiple distinct businesses sharing a similar name and no anchor (location, phone) lets you isolate which one is this lead. Do NOT write briefs that blend or hedge across multiple businesses.

Otherwise, provide a JSON response with these fields:
- ownerFirstName: The owner/principal/founder's FIRST name. HUNT HARD for this across EVERY source in the research data before giving up: website About/Team page content; "owned by" / "founded by" / "owner: X" phrasing anywhere; Google review text and owner responses (reviews often say "Mike and his crew..." and owner replies are often signed with a name); BBB profiles (principal/contact listings); LinkedIn results; Facebook page intro/about text; local news mentions; a family name in the business name confirmed elsewhere ("Lyons Electrical" + a Mr. Lyons in reviews). Report a name ONLY if it appears in the data — NEVER guess or invent one. Use null if genuinely absent.
- ownerLastName: The owner's LAST name under the same rule, else null. If only a first name appears (common in review responses), return the first name with ownerLastName null.
- contactEmail: A contact email address that appears verbatim in the research data (the owner's, or a business info@/contact@ address). Must be a real email string found in the data. Use null if none is present. NEVER guess or construct an email.
- companyBrief: A 2-3 paragraph overview of the company (incorporate website content for accuracy)
- contactBrief: A 2-3 sentence overview of the owner/contact and the business, useful for a cold call
- competitiveIntel: Key competitive insights (reference specific tools/products from their website)
- recommendedAngle: Best approach angle for outreach. IMPORTANT: if the Company Description shows "Running Meta ads", lead the angle with the already-paying-for-clicks pitch — acknowledge they're spending on ads, name the leak (those clicks hit a weak or missing landing page and don't convert), and position Elenos as the system that fixes it.
- triggerEvents: Array of {title, type, date} — recent trigger events (rebrand, new location, hiring, etc.)
- techStack: Array of known technologies used (from website and search results)
- recentNews: Array of {title, date, url} — recent news items
- jobPostings: Array of {title, department} — relevant job postings (from career page scraping)
- socialHighlights: Array of strings — key social media activity highlights relevant to sales outreach

Return ONLY valid JSON, no markdown.`;

    const { text: responseText } = await callClaudeApi(
      anthropicApiKey,
      claudeModel,
      "You are a B2B sales research analyst with expertise in multi-source data synthesis.",
      enrichPrompt
    );

    let enrichment: Record<string, unknown>;
    try {
      enrichment = JSON.parse(responseText);
    } catch {
      // Try extracting JSON from markdown code block
      const jsonMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (jsonMatch) {
        enrichment = JSON.parse(jsonMatch[1].trim());
      } else {
        enrichment = { raw: responseText };
      }
    }

    // Identity ambiguity bail: research matched multiple distinct businesses
    // with the same name — a blended profile is useless for outreach, so
    // disqualify instead of writing briefs (and skip sequence tokens later).
    if (enrichment.identityAmbiguous === true) {
      const identityReason =
        sanitizeEnrichmentText(enrichment.identityReason) ||
        "Research matched multiple distinct businesses sharing this name; the lead's business could not be isolated.";
      await prisma.lead.update({
        where: { id: leadId },
        data: {
          status: "DISQUALIFIED",
          icpScoreReasoning: `Disqualified during enrichment — ambiguous identity: ${identityReason}`,
          timingScore: "nurture",
          timingReasoning: "Business identity could not be verified.",
        },
      });
      await prisma.activity.create({
        data: {
          leadId,
          userId,
          type: "LEAD_SCORED",
          title: "Disqualified during enrichment: ambiguous identity",
          description: identityReason.slice(0, 500),
          metadata: JSON.stringify({ status: "DISQUALIFIED", identityAmbiguous: true, batch: true }),
        },
      });
      return { ambiguous: true };
    }

    // Backfill the owner's name + email if the research surfaced them.
    // Done BEFORE the meaningful-content gate so a discovered contact survives
    // even when the rest of the briefs come back thin (common for tiny shops).
    const ownerFirst = sanitizeEnrichmentText(enrichment.ownerFirstName);
    const ownerLast = sanitizeEnrichmentText(enrichment.ownerLastName);
    const rawEmail = sanitizeEnrichmentText(enrichment.contactEmail);
    const validEmail =
      rawEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawEmail) ? rawEmail.toLowerCase() : null;

    // "Placeholder" covers the legacy Unknown/Owner names AND the new
    // company-name-as-display-name fallback — both should yield to a real
    // owner name once research finds one.
    const isPlaceholderName = (value: string | null | undefined) =>
      !value ||
      ["unknown", "owner", "contact", "n/a"].includes(value.trim().toLowerCase()) ||
      value.trim().toLowerCase() === lead.companyName.trim().toLowerCase();

    const contactUpdate: { firstName?: string; lastName?: string; email?: string; emailVerified?: boolean } = {};
    if (ownerFirst && isPlaceholderName(lead.firstName)) {
      contactUpdate.firstName = ownerFirst;
      contactUpdate.lastName = ownerLast || "";
    }
    if (validEmail && !lead.email) {
      contactUpdate.email = validEmail;
      contactUpdate.emailVerified = false;
    }
    if (Object.keys(contactUpdate).length > 0) {
      await prisma.lead.update({ where: { id: leadId }, data: contactUpdate }).catch(() => {});
    }

    if (!hasMeaningfulEnrichmentContent(enrichment)) {
      throw new Error(
        "Enrichment returned non-informative content. Lead was not marked as enriched."
      );
    }

    const companyBrief = sanitizeEnrichmentText(enrichment.companyBrief);
    const contactBrief = sanitizeEnrichmentText(enrichment.contactBrief);
    const competitiveIntel = sanitizeEnrichmentText(enrichment.competitiveIntel);
    const recommendedAngle = sanitizeEnrichmentText(enrichment.recommendedAngle);
    const triggerEvents = sanitizeStructuredArray(enrichment.triggerEvents);
    const techStack = sanitizeStructuredArray(enrichment.techStack);
    const recentNews = sanitizeStructuredArray(enrichment.recentNews);
    const jobPostings = sanitizeStructuredArray(enrichment.jobPostings);
    const socialHighlights = sanitizeStructuredArray(enrichment.socialHighlights);

    await prisma.lead.update({
      where: { id: leadId },
      data: {
        companyBrief,
        contactBrief,
        competitiveIntel,
        recommendedAngle,
        triggerEvents: triggerEvents.length > 0 ? JSON.stringify(triggerEvents) : null,
        techStack: techStack.length > 0 ? JSON.stringify(techStack) : null,
        recentNews: recentNews.length > 0 ? JSON.stringify(recentNews) : null,
        jobPostings: jobPostings.length > 0 ? JSON.stringify(jobPostings) : null,
        socialActivity: socialHighlights.length > 0
          ? JSON.stringify(socialHighlights)
          : (multiSourceData.socialData.posts.length > 0
            ? JSON.stringify(multiSourceData.socialData)
            : null),
        websiteContent: multiSourceData.websiteData.pages.length > 0
          ? JSON.stringify({
              pagesScraped: multiSourceData.websiteData.pages.map(p => p.url),
              hasCareerPage: !!multiSourceData.websiteData.careerPage,
            })
          : null,
        enrichedAt: new Date(),
        enrichmentVersion: { increment: 1 },
        status: "ENRICHED",
      },
    });

    // Track enrichment sources in activity
    const sources: string[] = ["Serper"];
    if (multiSourceData.websiteData.pages.length > 0) sources.push("Web Scraping");
    if (multiSourceData.socialData.posts.length > 0) sources.push("Social Intel");
    if (multiSourceData.apifyData.items.length > 0) sources.push("Apify Actor");

    await prisma.activity.create({
      data: {
        leadId,
        userId,
        type: "LEAD_ENRICHED",
        title: "Lead enriched",
        description: `Enrichment completed for ${lead.firstName} ${lead.lastName} via ${sources.join(" + ")}`,
        metadata: JSON.stringify({
          batch: true,
          sources,
          socialPostsFound: multiSourceData.socialData.posts.length,
          pagesScraped: multiSourceData.websiteData.pages.length,
        }),
      },
    });

    return { ambiguous: false };
  } catch (error) {
    await prisma.lead
      .update({ where: { id: leadId }, data: { status: "QUALIFIED" } })
      .catch(() => {});
    throw error;
  }
}

// ============================================================
// Job Progress Tracking
// ============================================================

async function updateJobProgress(
  jobId: string,
  progress: DiscoveryProgress
): Promise<void> {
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

// ============================================================
// Main Pipeline Orchestrator
// ============================================================

export async function runDiscoveryPipeline(
  options: DiscoveryOptions
): Promise<DiscoveryResult> {
  const startTime = Date.now();
  const {
    userId,
    jobId,
    icpId,
    maxLeads,
    enrichmentFeatures,
    apifyDiscoveryEnabled,
    apifyDiscoveryActorId,
  } = options;
  const errors: DiscoveryProgress["errors"] = [];

  const progress: DiscoveryProgress = {
    phase: "SEARCHING",
    searched: 0,
    deduplicated: 0,
    created: 0,
    scored: 0,
    qualified: 0,
    enriched: 0,
    errors: [],
    logs: [],
  };

  try {
    addLog(progress, "Pipeline started");
    await updateJobProgress(jobId, progress);

    // ---- Load ICP ----
    const icp = icpId
      ? await prisma.icpDefinition.findUnique({ where: { id: icpId } })
      : await prisma.icpDefinition.findFirst({ where: { isActive: true } });

    if (!icp) throw new Error("No active ICP definition found");
    addLog(progress, `Loaded ICP: "${icp.name}" (threshold: ${icp.scoreThreshold})`);

    // ---- Create Batch ----
    const batch = await prisma.batch.create({
      data: {
        name: `${icp.name} — ${new Date().toLocaleString("en-US", {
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
    addLog(progress, `Created batch: "${batch.name}"`);

    // ---- Load API keys from SystemSettings ----
    const anthropicApiKey = await getSystemSetting("anthropicApiKey");
    if (!anthropicApiKey) throw new Error("Anthropic API key not configured in Settings");
    const resolvedAnthropicApiKey = anthropicApiKey;
    addLog(progress, "Loaded Anthropic API key");

    const serperApiKey = await getSystemSetting("serperApiKey");
    if (!serperApiKey) throw new Error("Serper API key not configured in Settings");
    const resolvedSerperApiKey = serperApiKey;
    addLog(progress, "Loaded Serper API key");

    const claudeModel =
      (await getSystemSetting("claudeModel")) || "claude-sonnet-4-20250514";
    addLog(progress, `Using Claude model: ${claudeModel}`);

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

    // ---- Determine max leads ----
    const limitSetting =
      (await getSystemSetting("dailyDiscoveryLimit")) ||
      (await getSystemSetting("daily_discovery_limit"));
    const parsedLimit = parseInt(limitSetting || "100", 10);
    const dailyLimit = maxLeads || (Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 100);
    addLog(progress, `Discovery limit: ${dailyLimit} leads`);
    await updateJobProgress(jobId, progress);

    // ---- Map ICP → Apollo params ----
    const apolloParams = mapIcpToApolloParams(icp as IcpRecord);
    addLog(progress, "Mapped ICP to Apollo search parameters");

    // ---- Search Apollo — paginate until we find enough NEW leads ----
    // Optimizations:
    // 1. Pre-check Apollo IDs against DB BEFORE calling enrichPersonById (saves API credits)
    // 2. Resume from last searched page per ICP (don't re-search same pages)
    // 3. Allow up to 50 pages (5000 results) for large ICPs
    // 4. Auto-reset after consecutive empty pages
    const lastPageKey = `lastApolloPage_${icp.id}`;
    const lastPageSetting = await getSystemSetting(lastPageKey);
    const startPage = lastPageSetting ? Math.max(1, parseInt(lastPageSetting, 10)) : 1;

    addLog(progress, `Searching Apollo for ${dailyLimit} NEW leads (starting page ${startPage}, will skip existing)...`);
    await updateJobProgress(jobId, progress);

    const newPeople: ApolloPerson[] = [];   // Only non-duplicate people
    let totalSearched = 0;
    let totalDuplicatesSkipped = 0;
    let currentPage = startPage;
    let consecutiveEmptyPages = 0;
    const MAX_PAGES = 50; // Allow up to 50 pages (5000 results)
    const MAX_CONSECUTIVE_EMPTY = 5; // Reset to page 1 after 5 consecutive pages of all duplicates

    // Apollo is optional. If no key is configured, skip Apollo search entirely
    // and rely on the Apify discovery source below (e.g. Google Maps).
    const apolloKey = await getSystemSetting("apolloApiKey");
    if (!apolloKey) {
      addLog(progress, "Apollo API key not configured — skipping Apollo search, using Apify discovery source only", "warn");
      await updateJobProgress(jobId, progress);
    }

    while (apolloKey && newPeople.length < dailyLimit && currentPage <= MAX_PAGES) {
      // Search this page
      apolloParams.page = currentPage;
      apolloParams.per_page = 100; // Always fetch full pages for efficiency

      let pageResults: ApolloSearchResult[];
      let totalAvailable = 0;
      try {
        const response = await searchPeople(apolloParams);
        pageResults = response.people;
        totalAvailable = response.total_entries || 0;
        totalSearched += pageResults.length;
        progress.searched = totalSearched;
        addLog(progress, `Page ${currentPage}: ${pageResults.length} results (${totalSearched} total searched, ${totalAvailable} available in Apollo)`);
        await updateJobProgress(jobId, progress);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Apollo search failed";
        if (totalSearched > 0) {
          addLog(progress, `Page ${currentPage} failed: ${message}`, "warn");
          errors.push({ phase: "SEARCHING", message });
          break;
        }
        throw err;
      }

      if (pageResults.length === 0) {
        addLog(progress, "No more results from Apollo", "info");
        break;
      }

      // ---- PRE-CHECK: Filter out known Apollo IDs BEFORE enriching (saves API credits) ----
      const searchResultIds = pageResults.map((r) => r.id).filter(Boolean);
      const existingByApolloId = await prisma.lead.findMany({
        where: { apolloPersonId: { in: searchResultIds } },
        select: { apolloPersonId: true },
      });
      const knownApolloIds = new Set(existingByApolloId.map((l) => l.apolloPersonId));
      const unknownResults = pageResults.filter((r) => !knownApolloIds.has(r.id));
      const preFilterSkipped = pageResults.length - unknownResults.length;

      if (preFilterSkipped > 0) {
        addLog(progress, `Page ${currentPage}: pre-filtered ${preFilterSkipped} known Apollo IDs (skipping enrichment API calls)`, "info");
      }

      // Only enrich UNKNOWN people — saves Apollo API credits
      const pagePeople: ApolloPerson[] = [];
      for (let i = 0; i < unknownResults.length; i++) {
        const result = unknownResults[i];
        try {
          const enriched = await enrichPersonById(result.id);
          if (enriched.person) {
            pagePeople.push(enriched.person);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : "Person enrichment failed";
          errors.push({ phase: "SEARCHING", message: `Enrich ${result.id}: ${message}` });
        }
      }

      // Final dedup check (catches email-based duplicates too)
      const pageNew = await deduplicateResults(pagePeople);
      const pageDuplicates = preFilterSkipped + (pagePeople.length - pageNew.length);
      totalDuplicatesSkipped += pageDuplicates;

      if (pageNew.length > 0) {
        consecutiveEmptyPages = 0;
        // Only take as many as we need to reach dailyLimit
        const needed = dailyLimit - newPeople.length;
        newPeople.push(...pageNew.slice(0, needed));
        addLog(progress, `Page ${currentPage}: ${pageNew.length} new leads, ${pageDuplicates} duplicates skipped (${newPeople.length}/${dailyLimit} target)`, "success");
      } else {
        consecutiveEmptyPages++;
        addLog(progress, `Page ${currentPage}: all ${pageResults.length} were duplicates — paging forward... (${consecutiveEmptyPages}/${MAX_CONSECUTIVE_EMPTY} empty pages)`, "warn");

        // If we've hit too many consecutive empty pages, Apollo pool is exhausted for this ICP
        if (consecutiveEmptyPages >= MAX_CONSECUTIVE_EMPTY) {
          addLog(progress, `${MAX_CONSECUTIVE_EMPTY} consecutive pages of all duplicates — Apollo pool exhausted for this ICP. Try adjusting ICP criteria.`, "warn");
          // Reset page tracking so next run starts fresh
          await prisma.systemSetting.upsert({
            where: { key: lastPageKey },
            create: { key: lastPageKey, value: "1" },
            update: { value: "1" },
          });
          break;
        }
      }

      await updateJobProgress(jobId, progress);

      // Stop if we've exhausted Apollo's results
      if (totalSearched >= totalAvailable) {
        addLog(progress, `Reached end of Apollo results (${totalAvailable} total available)`, "info");
        break;
      }

      currentPage++;
    }

    // Save last searched page so next discovery run continues from here
    await prisma.systemSetting.upsert({
      where: { key: lastPageKey },
      create: { key: lastPageKey, value: String(currentPage) },
      update: { value: String(currentPage) },
    });

    if (currentPage > MAX_PAGES && newPeople.length < dailyLimit) {
      addLog(progress, `Hit max page limit (${MAX_PAGES} pages). Found ${newPeople.length} new leads.`, "warn");
    }

    progress.searched = totalSearched;
    progress.deduplicated = totalDuplicatesSkipped;
    addLog(progress, `Apollo search complete: ${totalSearched} searched, ${totalDuplicatesSkipped} duplicates skipped, ${newPeople.length} new leads found`, "success");
    await updateJobProgress(jobId, progress);

    // ---- Create leads (Apollo) ----
    const leadIds: string[] = [];
    if (newPeople.length > 0) {
      addLog(progress, `Creating ${newPeople.length} Apollo lead records...`);
      const apolloLeadIds = await createLeads(newPeople, userId, batch.id);
      leadIds.push(...apolloLeadIds);
      addLog(progress, `Created ${apolloLeadIds.length} Apollo leads`, "success");
    } else {
      addLog(progress, "No net-new Apollo leads found (duplicates exhausted)", "warn");
    }

    // ---- Serper Places: primary company discovery source ----
    // Same Google Maps signals the Apify actor scrapes (rating, review
    // count, website, phone, category) at ~1 credit per ~10 places.
    // On by default; disable with setting serperPlacesDiscoveryEnabled=false.
    const useSerperPlaces = parseBooleanSetting(
      await getSystemSetting("serperPlacesDiscoveryEnabled"),
      true
    );
    if (useSerperPlaces && leadIds.length < dailyLimit) {
      const remaining = dailyLimit - leadIds.length;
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
          verticals: safeParseArray(icp.targetIndustries) as string[],
          locations: icp.targetLocations
            ? (safeParseArray(icp.targetLocations) as string[])
            : [],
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
        leadIds.push(...ingested.leadIds);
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
        errors.push({ phase: "SEARCHING", message: `Serper Places: ${message}` });
        addLog(progress, `Serper Places discovery failed: ${message}`, "warn");
      }
    }

    // ---- Optional: Apify actor as fallback discovery source ----
    if (useApifyDiscovery) {
      if (configuredApifyDiscoveryActorIds.length === 0) {
        addLog(progress, "Apify discovery source enabled but no actor IDs configured — skipping", "warn");
      } else if (leadIds.length >= dailyLimit) {
        addLog(progress, "Discovery limit already reached — skipping Apify discovery source");
      } else {
        for (let actorIndex = 0; actorIndex < configuredApifyDiscoveryActorIds.length; actorIndex++) {
          if (leadIds.length >= dailyLimit) break;
          const actorRef = configuredApifyDiscoveryActorIds[actorIndex];
          const { agentType, agentId } = parseApifyAgentReference(actorRef);
          const remaining = dailyLimit - leadIds.length;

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
              ? buildGoogleMapsActorInput(icp, remaining)
              : isFbAds
              ? buildFacebookAdsActorInput(icp, remaining)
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

            leadIds.push(...ingested.leadIds);
            addLog(
              progress,
              `Apify ${agentLabel} ${actorRef}: ${ingested.leadIds.length} leads created (${ingested.parsed} parsed, ${ingested.duplicates} duplicates, ${ingested.skipped} skipped)`,
              ingested.leadIds.length > 0 ? "success" : "warn"
            );
          } catch (err) {
            const message = err instanceof Error ? err.message : "Apify discovery source failed";
            errors.push({ phase: "SEARCHING", message: `Apify discovery (${actorRef}): ${message}` });
            addLog(progress, `Apify discovery source ${actorRef} failed: ${message}`, "warn");
          }
        }
      }
    }

    progress.created = leadIds.length;

    if (leadIds.length === 0) {
      addLog(progress, "No new leads created from Apollo, Serper Places, or Apify sources.", "warn");
      progress.phase = "COMPLETE";
      await updateJobProgress(jobId, progress);
      return {
        jobId,
        totalSearched: progress.searched,
        totalCreated: 0,
        totalScored: 0,
        totalQualified: 0,
        totalDisqualified: 0,
        totalEnriched: 0,
        errors,
        durationMs: Date.now() - startTime,
      };
    }

    // Update batch lead count
    await prisma.batch.update({
      where: { id: batch.id },
      data: { totalLeads: leadIds.length },
    });
    await updateJobProgress(jobId, progress);

    // Log batch discovery activity
    await prisma.activity.create({
      data: {
        userId,
        type: "LEAD_DISCOVERED",
        title: `Discovery: ${leadIds.length} new leads`,
        description: `Searched ${progress.searched} profiles, skipped ${progress.deduplicated} Apollo duplicates. ICP: ${icp.name}`,
        metadata: JSON.stringify({
          icpId: icp.id,
          icpName: icp.name,
          searched: progress.searched,
          duplicatesSkipped: progress.deduplicated,
          created: leadIds.length,
          jobId,
        }),
      },
    });

    // ---- Score leads concurrently (10 at a time) ----
    progress.phase = "SCORING";
    addLog(progress, `Scoring ${leadIds.length} leads against ICP "${icp.name}" (10 concurrent)...`);
    await updateJobProgress(jobId, progress);

    // Pre-load lead info for scoring logs
    const leadsForScoring = await prisma.lead.findMany({
      where: { id: { in: leadIds } },
      select: { id: true, firstName: true, lastName: true, companyName: true },
    });
    const scoringLeadMap = new Map(leadsForScoring.map((l) => [l.id, l]));

    const SCORING_CONCURRENCY = 4;
    let scoringIndex = 0;

    const scoreWorker = async () => {
      while (scoringIndex < leadIds.length) {
        const i = scoringIndex++;
        const leadId = leadIds[i];
        try {
          const leadInfo = scoringLeadMap.get(leadId);
          const leadName = leadInfo ? `${leadInfo.firstName} ${leadInfo.lastName}` : "Unknown";
          const companyName = leadInfo?.companyName || "Unknown";

          const qualified = await scoreLead(
            leadId,
            icp as IcpRecord,
            userId,
            resolvedAnthropicApiKey,
            claudeModel
          );
          progress.scored++;
          if (qualified) progress.qualified++;

          // Fetch score for log
          const scored = await prisma.lead.findUnique({
            where: { id: leadId },
            select: { icpScore: true },
          });
          const scoreVal = scored?.icpScore != null ? Math.round(scored.icpScore) : "?";

          addLog(
            progress,
            `Scored ${progress.scored}/${leadIds.length}: ${leadName} (${companyName}) — ${scoreVal}/100 ${qualified ? "QUALIFIED" : "DISQUALIFIED"}`,
            qualified ? "success" : "warn"
          );
          await updateJobProgress(jobId, progress);
        } catch (err) {
          const message = err instanceof Error ? err.message : "Scoring failed";
          errors.push({ leadId, phase: "SCORING", message });
          progress.scored++;
          progress.errors = errors;
          addLog(progress, `Error scoring lead ${i + 1}/${leadIds.length}: ${message}`, "error");
          await updateJobProgress(jobId, progress);
        }
      }
    };

    // Launch concurrent scoring workers
    const scoringWorkers = Array.from(
      { length: Math.min(SCORING_CONCURRENCY, leadIds.length) },
      () => scoreWorker()
    );
    await Promise.all(scoringWorkers);

    // ---- Enrich qualified leads ----
    progress.phase = "ENRICHING";
    await updateJobProgress(jobId, progress);

    const qualifiedLeads = await prisma.lead.findMany({
      where: { id: { in: leadIds }, status: "QUALIFIED" },
      select: { id: true, firstName: true, lastName: true, companyName: true },
    });

    const ENRICH_CONCURRENCY = parseConcurrency(
      process.env.DISCOVERY_ENRICH_CONCURRENCY,
      2
    );
    addLog(progress, `Enriching ${qualifiedLeads.length} qualified leads with Serper + Claude (${ENRICH_CONCURRENCY} concurrent)...`);
    await updateJobProgress(jobId, progress);

    let enrichIndex = 0;
    const enrichWorker = async () => {
      while (enrichIndex < qualifiedLeads.length) {
        const i = enrichIndex++;
        const ql = qualifiedLeads[i];
        const leadName = `${ql.firstName} ${ql.lastName}`;
        const companyName = ql.companyName || "Unknown";

        try {
          addLog(progress, `Enriching ${i + 1}/${qualifiedLeads.length}: ${leadName} (${companyName})...`);
          await updateJobProgress(jobId, progress);

          const { ambiguous } = await enrichSingleLead(
            ql.id,
            userId,
            resolvedSerperApiKey,
            resolvedAnthropicApiKey,
            claudeModel,
            effectiveEnrichmentFeatures
          );
          if (ambiguous) {
            addLog(progress, `Disqualified during enrichment: ${companyName} — ambiguous identity (multiple businesses share this name)`, "warn");
          } else {
            progress.enriched++;
            addLog(progress, `Enriched ${progress.enriched}/${qualifiedLeads.length}: ${leadName} (${companyName}) complete`, "success");
          }
          await updateJobProgress(jobId, progress);
        } catch (err) {
          const message = err instanceof Error ? err.message : "Enrichment failed";
          errors.push({ leadId: ql.id, phase: "ENRICHING", message });
          progress.errors = errors;
          addLog(progress, `Error enriching ${leadName} (${companyName}): ${message}`, "error");
          await updateJobProgress(jobId, progress);
        }
      }
    };

    const enrichWorkers = Array.from(
      { length: Math.min(ENRICH_CONCURRENCY, qualifiedLeads.length) },
      () => enrichWorker()
    );
    await Promise.all(enrichWorkers);

    // ---- Complete ----
    const duration = Math.round((Date.now() - startTime) / 1000);
    progress.phase = "COMPLETE";
    progress.errors = errors;
    addLog(progress, `Pipeline complete in ${duration}s: ${progress.searched} searched, ${progress.created} created, ${progress.qualified} qualified, ${progress.enriched} enriched`, "success");
    await updateJobProgress(jobId, progress);

    return {
      jobId,
      totalSearched: progress.searched,
      totalCreated: progress.created,
      totalScored: progress.scored,
      totalQualified: progress.qualified,
      totalDisqualified: progress.scored - progress.qualified,
      totalEnriched: progress.enriched,
      errors,
      durationMs: Date.now() - startTime,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pipeline failed";
    progress.phase = "FAILED";
    progress.errors = [
      ...errors,
      { phase: "PIPELINE", message },
    ];
    addLog(progress, `Pipeline failed: ${message}`, "error");
    await updateJobProgress(jobId, progress);
    throw error;
  }
}
