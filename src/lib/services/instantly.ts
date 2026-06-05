// ============================================================
// Instantly.ai API Service
// https://developer.instantly.ai/
// ============================================================

import { prisma } from "@/lib/prisma";
const INSTANTLY_API_BASE = "https://api.instantly.ai/api/v1";

// ============================================================
// Types
// ============================================================

export interface InstantlyLead {
  email: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  personalization?: string;
  phone?: string;
  website?: string;
  custom_variables?: Record<string, string>;
}

export interface InstantlyCampaign {
  id: string;
  name: string;
  status: number; // 0=draft, 1=active, 2=paused, 3=completed
  created_at: string;
  updated_at: string;
}

export interface InstantlyCampaignAnalytics {
  campaign_id: string;
  campaign_name: string;
  total_leads: number;
  contacted: number;
  emails_sent: number;
  emails_opened: number;
  emails_replied: number;
  emails_bounced: number;
  open_rate: number;
  reply_rate: number;
  bounce_rate: number;
}

export interface InstantlyReply {
  id: string;
  campaign_id: string;
  lead_email: string;
  subject: string;
  body: string;
  received_at: string;
  from_email: string;
  to_email: string;
  in_reply_to?: string;
}

export interface AddLeadResult {
  status: string;
  leads_added: number;
  leads_skipped: number;
}

// ============================================================
// Helper
// ============================================================

async function getApiKey(): Promise<string> {
  const envApiKey = process.env.INSTANTLY_API_KEY?.trim();
  if (envApiKey) return envApiKey;

  const setting = await prisma.systemSetting.findUnique({
    where: { key: "instantlyApiKey" },
    select: { value: true },
  });

  const dbApiKey = setting?.value?.trim();
  if (dbApiKey) return dbApiKey;

  throw new Error("Instantly API key not configured (set INSTANTLY_API_KEY or system setting instantlyApiKey)");
}

async function instantlyRequest<T>(
  endpoint: string,
  method: "GET" | "POST" | "PATCH" = "GET",
  body?: Record<string, unknown>,
  queryParams?: Record<string, string>
): Promise<T> {
  const apiKey = await getApiKey();

  let url = `${INSTANTLY_API_BASE}${endpoint}`;

  // Add API key and any additional query params
  const params = new URLSearchParams({ api_key: apiKey });
  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      params.set(key, value);
    }
  }
  url += `?${params.toString()}`;

  const options: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
    },
  };

  if (body && (method === "POST" || method === "PATCH")) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);

  // Handle rate limiting
  if (response.status === 429) {
    const retryAfter = response.headers.get("Retry-After");
    const waitTime = retryAfter ? parseInt(retryAfter, 10) * 1000 : 60000;
    throw new InstantlyRateLimitError(
      `Instantly API rate limit exceeded. Retry after ${waitTime / 1000} seconds.`,
      waitTime
    );
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new InstantlyApiError(
      `Instantly API error (${response.status}): ${errorText}`,
      response.status
    );
  }

  return (await response.json()) as T;
}

// ============================================================
// Error Classes
// ============================================================

export class InstantlyApiError extends Error {
  constructor(
    message: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "InstantlyApiError";
  }
}

export class InstantlyRateLimitError extends InstantlyApiError {
  constructor(
    message: string,
    public retryAfterMs: number
  ) {
    super(message, 429);
    this.name = "InstantlyRateLimitError";
  }
}

// ============================================================
// API Methods
// ============================================================

/**
 * Add a lead to a campaign in Instantly.
 *
 * TODO: Verify payload shape with actual API key.
 */
export async function addLeadToCampaign(
  campaignId: string,
  lead: InstantlyLead
): Promise<AddLeadResult> {
  return instantlyRequest<AddLeadResult>(
    "/lead/add",
    "POST",
    {
      campaign_id: campaignId,
      skip_if_in_workspace: true,
      leads: [
        {
          email: lead.email,
          first_name: lead.first_name,
          last_name: lead.last_name,
          company_name: lead.company_name,
          personalization: lead.personalization,
          phone: lead.phone,
          website: lead.website,
          ...lead.custom_variables,
        },
      ],
    }
  );
}

/**
 * Add multiple leads to a campaign in Instantly.
 *
 * TODO: Verify batch limit with actual API key.
 */
export async function addLeadsToCampaign(
  campaignId: string,
  leads: InstantlyLead[]
): Promise<AddLeadResult> {
  const formattedLeads = leads.map((lead) => ({
    email: lead.email,
    first_name: lead.first_name,
    last_name: lead.last_name,
    company_name: lead.company_name,
    personalization: lead.personalization,
    phone: lead.phone,
    website: lead.website,
    ...lead.custom_variables,
  }));

  return instantlyRequest<AddLeadResult>(
    "/lead/add",
    "POST",
    {
      campaign_id: campaignId,
      skip_if_in_workspace: true,
      leads: formattedLeads,
    }
  );
}

/**
 * List all campaigns in the Instantly workspace.
 *
 * TODO: Verify pagination params with actual API key.
 */
export async function listCampaigns(options?: {
  limit?: number;
  skip?: number;
}): Promise<InstantlyCampaign[]> {
  const queryParams: Record<string, string> = {};
  if (options?.limit) queryParams.limit = String(options.limit);
  if (options?.skip) queryParams.skip = String(options.skip);

  return instantlyRequest<InstantlyCampaign[]>(
    "/campaign/list",
    "GET",
    undefined,
    queryParams
  );
}

/**
 * Launch (activate) a campaign.
 *
 * TODO: Verify endpoint and payload with actual API key.
 */
export async function launchCampaign(
  campaignId: string
): Promise<{ status: string }> {
  return instantlyRequest<{ status: string }>(
    "/campaign/launch",
    "POST",
    { campaign_id: campaignId }
  );
}

/**
 * Pause a campaign.
 *
 * TODO: Verify endpoint and payload with actual API key.
 */
export async function pauseCampaign(
  campaignId: string
): Promise<{ status: string }> {
  return instantlyRequest<{ status: string }>(
    "/campaign/pause",
    "POST",
    { campaign_id: campaignId }
  );
}

/**
 * Get analytics for a specific campaign.
 *
 * TODO: Verify response shape with actual API key.
 */
export async function getCampaignAnalytics(
  campaignId: string
): Promise<InstantlyCampaignAnalytics> {
  return instantlyRequest<InstantlyCampaignAnalytics>(
    "/analytics/campaign/summary",
    "GET",
    undefined,
    { campaign_id: campaignId }
  );
}

/**
 * Get replies received across campaigns.
 *
 * TODO: Verify response shape and pagination with actual API key.
 */
export async function getReplies(options?: {
  campaignId?: string;
  limit?: number;
  skip?: number;
}): Promise<InstantlyReply[]> {
  const queryParams: Record<string, string> = {};
  if (options?.campaignId) queryParams.campaign_id = options.campaignId;
  if (options?.limit) queryParams.limit = String(options.limit);
  if (options?.skip) queryParams.skip = String(options.skip);

  return instantlyRequest<InstantlyReply[]>(
    "/unibox/emails",
    "GET",
    undefined,
    queryParams
  );
}
