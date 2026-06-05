// ============================================================
// Apollo.io API Service
// https://apolloio.github.io/apollo-api-docs/
// ============================================================

import { trackUsage } from "./cost-tracking";
import { prisma } from "@/lib/prisma";

const APOLLO_API_BASE = "https://api.apollo.io/v1";

// ============================================================
// Types
// ============================================================

export interface ApolloPersonSearchParams {
  q_organization_domains?: string[];
  person_titles?: string[];
  person_seniorities?: string[];
  q_organization_keyword_tags?: string[];
  organization_num_employees_ranges?: string[];
  person_locations?: string[];
  organization_locations?: string[];
  page?: number;
  per_page?: number;
}

export interface ApolloPerson {
  id: string;
  first_name: string;
  last_name: string;
  name: string;
  linkedin_url: string | null;
  title: string | null;
  seniority: string | null;
  email: string | null;
  email_status: string | null;
  phone_numbers: Array<{ raw_number: string; type: string }>;
  organization_id: string | null;
  organization: ApolloOrganization | null;
}

export interface ApolloOrganization {
  id: string;
  name: string;
  website_url: string | null;
  linkedin_url: string | null;
  estimated_num_employees: number | null;
  industry: string | null;
  raw_address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  short_description: string | null;
  annual_revenue: number | null;
  technology_names: string[];
  keywords: string[];
  founded_year: number | null;
}

export interface ApolloSearchResult {
  id: string;
  first_name: string;
  last_name_obfuscated?: string;
  title: string | null;
  has_email: boolean;
  has_city: boolean;
  has_state: boolean;
  has_country: boolean;
  organization?: {
    name: string;
    has_industry: boolean;
    has_employee_count: boolean;
  };
}

export interface ApolloSearchResponse {
  people: ApolloSearchResult[];
  total_entries: number;
}

// Legacy full-person response (from enrichment)
export interface ApolloFullSearchResponse {
  people: ApolloPerson[];
  pagination: {
    page: number;
    per_page: number;
    total_entries: number;
    total_pages: number;
  };
}

export interface ApolloEnrichPersonResponse {
  person: ApolloPerson;
}

export interface ApolloEnrichOrgResponse {
  organization: ApolloOrganization;
}

export interface ApolloEmailVerification {
  email: string;
  is_valid: boolean;
  is_disposable: boolean;
  is_role: boolean;
  is_free: boolean;
  status: string;
}

// ============================================================
// Helper
// ============================================================

async function getApiKey(): Promise<string> {
  const envApiKey = process.env.APOLLO_API_KEY?.trim();
  if (envApiKey) return envApiKey;

  const setting = await prisma.systemSetting.findUnique({
    where: { key: "apolloApiKey" },
    select: { value: true },
  });

  const dbApiKey = setting?.value?.trim();
  if (dbApiKey) return dbApiKey;

  throw new Error("Apollo API key not configured (set APOLLO_API_KEY or system setting apolloApiKey)");
}

async function apolloRequest<T>(
  endpoint: string,
  method: "GET" | "POST" = "POST",
  body?: Record<string, unknown>
): Promise<T> {
  const apiKey = await getApiKey();
  const url = `${APOLLO_API_BASE}${endpoint}`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-cache",
    "X-Api-Key": apiKey,
  };

  const options: RequestInit = {
    method,
    headers,
  };

  if (body && method === "POST") {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);

  // Handle rate limiting
  if (response.status === 429) {
    const retryAfter = response.headers.get("Retry-After");
    const waitTime = retryAfter ? parseInt(retryAfter, 10) * 1000 : 60000;
    throw new ApolloRateLimitError(
      `Apollo API rate limit exceeded. Retry after ${waitTime / 1000} seconds.`,
      waitTime
    );
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new ApolloApiError(
      `Apollo API error (${response.status}): ${errorText}`,
      response.status
    );
  }

  const data = (await response.json()) as T;

  // Track Apollo credit usage (1 credit per API call)
  void trackUsage({
    apolloCredits: 1,
    estimatedCostCents: 3,
  });

  return data;
}

// ============================================================
// Error Classes
// ============================================================

export class ApolloApiError extends Error {
  constructor(
    message: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "ApolloApiError";
  }
}

export class ApolloRateLimitError extends ApolloApiError {
  constructor(
    message: string,
    public retryAfterMs: number
  ) {
    super(message, 429);
    this.name = "ApolloRateLimitError";
  }
}

// ============================================================
// API Methods
// ============================================================

/**
 * Search for people matching the given criteria.
 * Uses the new api_search endpoint (old /search is deprecated).
 * NOTE: This returns summary data only — no emails/phones.
 * Use enrichPersonById() to get full contact details.
 */
export async function searchPeople(
  params: ApolloPersonSearchParams
): Promise<ApolloSearchResponse> {
  const body: Record<string, unknown> = {
    page: params.page || 1,
    per_page: params.per_page || 25,
  };

  if (params.q_organization_domains?.length) {
    body.q_organization_domains = params.q_organization_domains.join("\n");
  }
  if (params.person_titles?.length) {
    body.person_titles = params.person_titles;
  }
  if (params.person_seniorities?.length) {
    body.person_seniorities = params.person_seniorities;
  }
  if (params.q_organization_keyword_tags?.length) {
    body.q_organization_keyword_tags = params.q_organization_keyword_tags;
  }
  if (params.organization_num_employees_ranges?.length) {
    body.organization_num_employees_ranges = params.organization_num_employees_ranges;
  }
  if (params.person_locations?.length) {
    body.person_locations = params.person_locations;
  }
  if (params.organization_locations?.length) {
    body.organization_locations = params.organization_locations;
  }

  return apolloRequest<ApolloSearchResponse>(
    "/mixed_people/api_search",
    "POST",
    body
  );
}

/**
 * Enrich a person by Apollo ID to get full contact details.
 * This is required after api_search which only returns summary data.
 */
export async function enrichPersonById(
  apolloId: string
): Promise<ApolloEnrichPersonResponse> {
  return apolloRequest<ApolloEnrichPersonResponse>(
    "/people/match",
    "POST",
    { id: apolloId, reveal_personal_emails: false }
  );
}

/**
 * Enrich a person by email or LinkedIn URL.
 *
 * TODO: Test with actual API key and verify response shape.
 */
export async function enrichPerson(params: {
  email?: string;
  linkedin_url?: string;
  first_name?: string;
  last_name?: string;
  organization_name?: string;
  domain?: string;
}): Promise<ApolloEnrichPersonResponse> {
  if (!params.email && !params.linkedin_url) {
    throw new Error("Either email or linkedin_url is required for person enrichment");
  }

  return apolloRequest<ApolloEnrichPersonResponse>(
    "/people/match",
    "POST",
    params as Record<string, unknown>
  );
}

/**
 * Enrich an organization by domain.
 *
 * TODO: Test with actual API key and verify response shape.
 */
export async function enrichOrganization(params: {
  domain?: string;
  name?: string;
}): Promise<ApolloEnrichOrgResponse> {
  if (!params.domain && !params.name) {
    throw new Error("Either domain or name is required for organization enrichment");
  }

  return apolloRequest<ApolloEnrichOrgResponse>(
    "/organizations/enrich",
    "GET",
    params as Record<string, unknown>
  );
}

/**
 * Verify an email address.
 *
 * TODO: Test with actual API key and verify response shape.
 * TODO: Apollo may have a different endpoint for email verification.
 */
export async function verifyEmail(email: string): Promise<ApolloEmailVerification> {
  // TODO: Implement actual Apollo email verification API call
  // Apollo uses a credits-based system for email verification.
  // For now, return a stubbed response indicating the need for implementation.

  const response = await apolloRequest<{ email_data: ApolloEmailVerification }>(
    "/people/match",
    "POST",
    {
      email,
      reveal_personal_emails: false,
    }
  );

  // TODO: Map the actual Apollo response to our ApolloEmailVerification type
  // The actual response structure may differ from what we expect here.
  return (
    response.email_data || {
      email,
      is_valid: false,
      is_disposable: false,
      is_role: false,
      is_free: false,
      status: "unknown",
    }
  );
}

// ============================================================
// Utility Functions
// ============================================================

/**
 * Convert Apollo person data to our Lead format.
 */
export function apolloPersonToLead(person: ApolloPerson) {
  return {
    firstName: person.first_name,
    lastName: person.last_name,
    email: person.email,
    emailVerified: person.email_status === "verified",
    phone: person.phone_numbers?.[0]?.raw_number || null,
    linkedinUrl: person.linkedin_url,
    title: person.title,
    seniority: person.seniority,
    companyName: person.organization?.name || "",
    companyDomain: person.organization?.website_url
      ? new URL(person.organization.website_url).hostname
      : null,
    companyLinkedinUrl: person.organization?.linkedin_url || null,
    companySize: person.organization?.estimated_num_employees
      ? String(person.organization.estimated_num_employees)
      : null,
    industry: person.organization?.industry || null,
    companyLocation: [
      person.organization?.city,
      person.organization?.state,
      person.organization?.country,
    ]
      .filter(Boolean)
      .join(", ") || null,
    companyDescription: person.organization?.short_description || null,
    apolloPersonId: person.id,
    apolloOrgId: person.organization?.id || null,
    techStack: person.organization?.technology_names
      ? JSON.stringify(person.organization.technology_names)
      : null,
    source: "APOLLO_SEARCH" as const,
  };
}
