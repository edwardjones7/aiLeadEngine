// ============================================================
// Close CRM API Service
// https://developer.close.com/
// ============================================================

import { prisma } from "@/lib/prisma";
import {
  listCloseApiKeyCandidates,
  resolveCloseApiKey,
} from "@/lib/services/close-key";
import { sanitizeEnrichmentText } from "@/lib/services/enrichment-quality";

const CLOSE_API_BASE = "https://api.close.com/api/v1";

// ============================================================
// Types
// ============================================================

export interface CloseLeadCreateParams {
  name: string;
  url?: string;
  description?: string;
  status_id?: string;
  contacts?: CloseContactInput[];
  custom?: Record<string, unknown>;
}

export interface CloseLeadUpdateParams {
  name?: string;
  url?: string;
  description?: string;
  status_id?: string;
  custom?: Record<string, unknown>;
}

export interface CloseContactInput {
  name: string;
  title?: string;
  emails?: Array<{ email: string; type: string }>;
  phones?: Array<{ phone: string; type: string }>;
  urls?: Array<{ url: string; type: string }>;
}

export interface CloseContactCreateParams extends CloseContactInput {
  lead_id: string;
}

export interface CloseContactUpdateParams {
  name?: string;
  title?: string;
  emails?: Array<{ email: string; type: string }>;
  phones?: Array<{ phone: string; type: string }>;
  urls?: Array<{ url: string; type: string }>;
}

export interface CloseLead {
  id: string;
  display_name: string;
  name: string;
  url: string | null;
  description: string | null;
  status_id: string;
  status_label: string;
  contacts: CloseContact[];
  custom: Record<string, unknown>;
  date_created: string;
  date_updated: string;
  organization_id: string;
  created_by: string;
  updated_by: string;
}

export interface CloseContact {
  id: string;
  lead_id: string;
  name: string;
  title: string | null;
  emails: Array<{ email: string; type: string }>;
  phones: Array<{ phone: string; type: string }>;
  urls: Array<{ url: string; type: string }>;
  date_created: string;
  date_updated: string;
}

export interface CloseNote {
  id: string;
  lead_id: string;
  note: string;
  note_html: string;
  date_created: string;
  date_updated: string;
  created_by: string;
  updated_by: string;
}

export interface CloseEmailActivity {
  id: string;
  lead_id: string;
  contact_id: string;
  user_id: string;
  direction: "incoming" | "outgoing";
  subject: string;
  body_text: string;
  body_html: string;
  status: string;
  date_created: string;
  date_sent: string;
}

export interface CloseLeadStatus {
  id: string;
  label: string;
  organization_id: string;
}

export interface CloseCustomField {
  id: string;
  name: string;
  type: string;
  choices?: string[];
  editable_with_roles: string[];
}

export interface CloseSmartView {
  id: string;
  name: string;
  query: unknown;
  s_query: unknown;
  organization_id: string;
}

export interface CloseTask {
  id: string;
  lead_id: string;
  text: string;
  assigned_to: string | null;
  date: string | null;
  is_complete: boolean;
  date_created: string;
}

export interface CloseSearchResponse {
  has_more: boolean;
  total_results: number;
  data: CloseLead[];
}

export interface CloseImportResult {
  fetched: number;
  imported: number;
  updated: number;
  skipped: number;
  errors: Array<{ closeLeadId: string; message: string }>;
}

const VALID_INTERNAL_LEAD_STATUSES = new Set([
  "DISCOVERED",
  "SCORING",
  "QUALIFIED",
  "DISQUALIFIED",
  "ENRICHING",
  "ENRICHED",
  "SEQUENCED",
  "DEPLOYED",
  "REPLIED",
  "MEETING_BOOKED",
  "NURTURE",
  "REJECTED",
  "ARCHIVED",
]);

function mapCloseStatusToInternalStatus(
  statusId: string | null | undefined,
  statusLabel: string | null | undefined,
  mapping: Record<string, string>
): string | null {
  if (statusId && mapping[statusId]) {
    return mapping[statusId];
  }

  // Legacy support: some installs may map by label directly.
  if (statusLabel && mapping[statusLabel]) {
    return mapping[statusLabel];
  }

  // Legacy support: older data may be saved as { OVERLORD_STATUS: "Close Label" }.
  if (statusLabel) {
    for (const [key, value] of Object.entries(mapping)) {
      if (
        value === statusLabel &&
        VALID_INTERNAL_LEAD_STATUSES.has(key)
      ) {
        return key;
      }
    }
  }

  return null;
}

function splitFullName(fullName?: string | null): { firstName: string; lastName: string } {
  const cleaned = (fullName || "").trim();
  if (!cleaned) {
    return { firstName: "Unknown", lastName: "Contact" };
  }

  const parts = cleaned.split(/\s+/);
  const firstName = parts.shift() || "Unknown";
  const lastName = parts.join(" ") || "Contact";
  return { firstName, lastName };
}

function parseCompanyDomain(url?: string | null): string | null {
  if (!url) return null;
  try {
    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const hostname = new URL(normalized).hostname;
    return hostname.replace(/^www\./i, "") || null;
  } catch {
    return null;
  }
}

function pickPrimaryContact(contacts: CloseContact[] | undefined): CloseContact | null {
  if (!contacts || contacts.length === 0) return null;
  return contacts.find((c) => c.emails?.length > 0) || contacts[0];
}

function pickLinkedinUrl(contact: CloseContact | null): string | null {
  if (!contact?.urls || contact.urls.length === 0) return null;
  const linkedin = contact.urls.find(
    (u) =>
      u.type?.toLowerCase().includes("linkedin") ||
      u.url?.toLowerCase().includes("linkedin.com")
  );
  return linkedin?.url || contact.urls[0]?.url || null;
}

function normalizeTagValue(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((v) => String(v).trim())
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

function extractCloseTags(
  custom: Record<string, unknown> | null | undefined,
  tagFieldId: string | null
): string[] {
  if (!custom || typeof custom !== "object") return [];

  const candidates: unknown[] = [];
  if (tagFieldId) {
    candidates.push(custom[tagFieldId]);
    candidates.push(custom[`custom.${tagFieldId}`]);
  }

  for (const [key, value] of Object.entries(custom)) {
    if (key.toLowerCase().includes("tag")) {
      candidates.push(value);
    }
  }

  const tags = candidates.flatMap((value) => normalizeTagValue(value));
  return [...new Set(tags)];
}

// ============================================================
// Helper
// ============================================================

async function closeRequest<T>(
  endpoint: string,
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  body?: Record<string, unknown>,
  queryParams?: Record<string, string>
): Promise<T> {
  let url = `${CLOSE_API_BASE}${endpoint}`;

  if (queryParams) {
    const params = new URLSearchParams(queryParams);
    url += `?${params.toString()}`;
  }
  const candidates = await listCloseApiKeyCandidates();
  if (candidates.length === 0) {
    const { error } = await resolveCloseApiKey();
    throw new Error(error || "Close API key not configured");
  }

  let lastError: CloseApiError | CloseRateLimitError | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const options: RequestInit = {
      method,
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        // Close uses HTTP Basic Auth with API key as username, empty password
        "Authorization": `Basic ${Buffer.from(`${candidate.apiKey}:`).toString("base64")}`,
      },
    };

    if (body && (method === "POST" || method === "PUT")) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);

    if (response.status === 401 && i < candidates.length - 1) {
      continue;
    }

    // Handle rate limiting (Close uses 429 with Retry-After header)
    if (response.status === 429) {
      const retryAfter = response.headers.get("Retry-After");
      const rateLimit = response.headers.get("X-Rate-Limit-Limit");
      const rateLimitRemaining = response.headers.get("X-Rate-Limit-Remaining");
      const rateLimitReset = response.headers.get("X-Rate-Limit-Reset");

      const waitTime = retryAfter ? parseFloat(retryAfter) * 1000 : 60000;
      lastError = new CloseRateLimitError(
        `Close API rate limit exceeded (${rateLimitRemaining}/${rateLimit} remaining, resets at ${rateLimitReset}). Retry after ${waitTime / 1000} seconds.`,
        waitTime
      );
      break;
    }

    if (!response.ok) {
      const errorText = await response.text();
      const keyHint = response.status === 401
        ? ` [key source: ${candidate.source}, suffix: ${candidate.apiKey.slice(-4)}]`
        : "";
      lastError = new CloseApiError(
        `Close API error (${response.status})${keyHint}: ${errorText}`,
        response.status
      );
      break;
    }

    // Handle 204 No Content responses
    if (response.status === 204) {
      return {} as T;
    }

    return (await response.json()) as T;
  }

  throw lastError || new Error("Close API request failed");
}

// ============================================================
// Error Classes
// ============================================================

export class CloseApiError extends Error {
  constructor(
    message: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "CloseApiError";
  }
}

export class CloseRateLimitError extends CloseApiError {
  constructor(
    message: string,
    public retryAfterMs: number
  ) {
    super(message, 429);
    this.name = "CloseRateLimitError";
  }
}

// ============================================================
// API Methods
// ============================================================

export async function createLead(
  params: CloseLeadCreateParams
): Promise<CloseLead> {
  return closeRequest<CloseLead>("/lead/", "POST", params as Record<string, unknown>);
}

export async function updateLead(
  leadId: string,
  params: CloseLeadUpdateParams
): Promise<CloseLead> {
  return closeRequest<CloseLead>(`/lead/${leadId}/`, "PUT", params as Record<string, unknown>);
}

export async function createContact(
  params: CloseContactCreateParams
): Promise<CloseContact> {
  return closeRequest<CloseContact>("/contact/", "POST", params as Record<string, unknown>);
}

export async function updateContact(
  contactId: string,
  params: CloseContactUpdateParams
): Promise<CloseContact> {
  return closeRequest<CloseContact>(`/contact/${contactId}/`, "PUT", params as Record<string, unknown>);
}

export async function searchLeads(
  query: string,
  options?: { limit?: number; skip?: number }
): Promise<CloseSearchResponse> {
  const queryParams: Record<string, string> = {
    query,
  };
  if (options?.limit) queryParams._limit = String(options.limit);
  if (options?.skip) queryParams._skip = String(options.skip);

  return closeRequest<CloseSearchResponse>("/lead/", "GET", undefined, queryParams);
}

export async function createNote(
  leadId: string,
  note: string
): Promise<CloseNote> {
  return closeRequest<CloseNote>("/activity/note/", "POST", {
    lead_id: leadId,
    note,
  });
}

export async function logEmailActivity(params: {
  leadId: string;
  contactId: string;
  direction: "incoming" | "outgoing";
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  status?: string;
  dateSent?: string;
}): Promise<CloseEmailActivity> {
  return closeRequest<CloseEmailActivity>("/activity/email/", "POST", {
    lead_id: params.leadId,
    contact_id: params.contactId,
    direction: params.direction,
    subject: params.subject,
    body_text: params.bodyText,
    body_html: params.bodyHtml || params.bodyText,
    status: params.status || "sent",
    date_sent: params.dateSent || new Date().toISOString(),
  });
}

export async function getLeadStatuses(): Promise<CloseLeadStatus[]> {
  const response = await closeRequest<{ data: CloseLeadStatus[] }>("/status/lead/");
  return response.data;
}

export async function getCustomFields(): Promise<CloseCustomField[]> {
  const response = await closeRequest<{ data: CloseCustomField[] }>("/custom_field/lead/");
  return response.data;
}

export async function createSmartView(params: {
  name: string;
  query: string;
}): Promise<CloseSmartView> {
  return closeRequest<CloseSmartView>("/saved_search/", "POST", {
    name: params.name,
    query: params.query,
    type: "lead",
  });
}

export async function listSmartViews(): Promise<CloseSmartView[]> {
  const response = await closeRequest<{ data: CloseSmartView[] }>("/saved_search/", "GET", undefined, { type: "lead" });
  return response.data;
}

export async function deleteSmartView(id: string): Promise<void> {
  await closeRequest<Record<string, never>>(`/saved_search/${id}/`, "DELETE");
}

export async function createCustomField(params: {
  name: string;
  type: string;
  choices?: string[];
}): Promise<CloseCustomField> {
  return closeRequest<CloseCustomField>("/custom_field/lead/", "POST", params as Record<string, unknown>);
}

export async function updateCustomField(
  fieldId: string,
  params: { choices?: string[] }
): Promise<CloseCustomField> {
  return closeRequest<CloseCustomField>(`/custom_field/lead/${fieldId}/`, "PUT", params as Record<string, unknown>);
}

export async function createCloseTask(params: {
  lead_id: string;
  text: string;
  assigned_to?: string;
  date?: string;
}): Promise<CloseTask> {
  return closeRequest<CloseTask>("/task/", "POST", {
    ...params,
    is_complete: false,
  });
}

export async function getLeadById(leadId: string): Promise<CloseLead> {
  return closeRequest<CloseLead>(`/lead/${leadId}/`);
}

export async function getRecentlyUpdatedLeads(
  since: Date,
  limit = 100
): Promise<CloseLead[]> {
  const sinceStr = since.toISOString().split("T")[0]; // YYYY-MM-DD
  const query = `date_updated > ${sinceStr}`;
  const results = await searchLeads(query, { limit });
  return results.data;
}

// ============================================================
// Import Leads from Close CRM (Close -> Overlord)
// ============================================================

export async function importLeadsFromClose(options: {
  userId: string;
  maxLeads?: number;
  updateExisting?: boolean;
}): Promise<CloseImportResult> {
  const maxLeads = Math.max(1, Math.min(options.maxLeads ?? 1000, 5000));
  const updateExisting = options.updateExisting ?? true;

  const statusMappingSetting = await prisma.systemSetting.findUnique({
    where: { key: "close_status_mapping" },
    select: { value: true },
  });
  let statusMapping: Record<string, string> = {};
  if (statusMappingSetting?.value) {
    try {
      statusMapping = JSON.parse(statusMappingSetting.value);
    } catch {
      statusMapping = {};
    }
  }

  let tagFieldId: string | null = null;
  try {
    const { getFieldMap } = await import("./close-setup");
    const fieldMap = await getFieldMap();
    tagFieldId = fieldMap?.tags || null;
  } catch {
    // Optional: importing still works without mapped tag field.
  }

  const result: CloseImportResult = {
    fetched: 0,
    imported: 0,
    updated: 0,
    skipped: 0,
    errors: [],
  };

  const pageSize = 100;
  let skip = 0;

  while (result.fetched < maxLeads) {
    const remaining = maxLeads - result.fetched;
    const response = await closeRequest<CloseSearchResponse>(
      "/lead/",
      "GET",
      undefined,
      {
        _limit: String(Math.min(pageSize, remaining)),
        _skip: String(skip),
      }
    );

    if (!response.data || response.data.length === 0) break;

    for (const closeLead of response.data) {
      result.fetched++;

      try {
        const contact = pickPrimaryContact(closeLead.contacts);
        if (!contact) {
          result.skipped++;
          continue;
        }

        const { firstName, lastName } = splitFullName(
          contact.name || closeLead.display_name
        );
        const email = contact.emails?.[0]?.email?.trim() || null;
        const phone = contact.phones?.[0]?.phone?.trim() || null;
        const linkedinUrl = pickLinkedinUrl(contact);
        const mappedStatus =
          mapCloseStatusToInternalStatus(
            closeLead.status_id,
            closeLead.status_label,
            statusMapping
          ) || "DISCOVERED";
        const closeTags = extractCloseTags(closeLead.custom, tagFieldId);

        const leadData = {
          firstName,
          lastName,
          email,
          phone,
          linkedinUrl,
          title: contact.title || null,
          companyName: closeLead.name || closeLead.display_name || "Unknown Company",
          companyDomain: parseCompanyDomain(closeLead.url),
          companyDescription: closeLead.description || null,
          source: "CLOSE_IMPORT" as const,
          status: mappedStatus,
          closeLeadId: closeLead.id,
          closeSyncedAt: new Date(),
          closeStatusId: closeLead.status_id || null,
          closeTags: closeTags.length > 0 ? JSON.stringify(closeTags) : null,
        };

        const existing = await prisma.lead.findFirst({
          where: {
            OR: [
              { closeLeadId: closeLead.id },
              ...(email
                ? [{ email: { equals: email, mode: "insensitive" as const } }]
                : []),
            ],
          },
          select: { id: true },
        });

        if (existing) {
          if (!updateExisting) {
            result.skipped++;
            continue;
          }

          await prisma.lead.update({
            where: { id: existing.id },
            data: leadData,
          });
          result.updated++;
        } else {
          await prisma.lead.create({
            data: {
              ...leadData,
              createdById: options.userId,
            },
          });
          result.imported++;
        }
      } catch (error) {
        result.errors.push({
          closeLeadId: closeLead.id,
          message: error instanceof Error ? error.message : "Import failed",
        });
      }
    }

    skip += response.data.length;
    if (!response.has_more || response.data.length < Math.min(pageSize, remaining)) {
      break;
    }
  }

  await prisma.activity.create({
    data: {
      userId: options.userId,
      type: "LEAD_DISCOVERED",
      title: `Close import: ${result.imported} imported, ${result.updated} updated`,
      description: `Fetched ${result.fetched} Close leads. Skipped ${result.skipped}. Errors ${result.errors.length}.`,
      metadata: JSON.stringify(result),
    },
  });

  return result;
}

// ============================================================
// Utility: Build Close Lead Params from Internal Lead
// ============================================================

interface InternalLead {
  id: string;
  firstName: string;
  lastName: string;
  apolloPersonId?: string | null;
  apolloOrgId?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
  title?: string | null;
  seniority?: string | null;
  companyName: string;
  companyDomain?: string | null;
  companyLinkedinUrl?: string | null;
  companyDescription?: string | null;
  companySize?: string | null;
  industry?: string | null;
  companyLocation?: string | null;
  icpScore?: number | null;
  icpScoreReasoning?: string | null;
  timingScore?: string | null;
  timingReasoning?: string | null;
  painSignals?: string | null;
  companyBrief?: string | null;
  contactBrief?: string | null;
  competitiveIntel?: string | null;
  recommendedAngle?: string | null;
  triggerEvents?: string | null;
  techStack?: string | null;
  recentNews?: string | null;
  jobPostings?: string | null;
  socialActivity?: string | null;
  websiteContent?: string | null;
  status?: string;
  closeLeadId?: string | null;
  closeTags?: string | null;
  enrichedAt?: Date | null;
  source?: string;
  batch?: { name: string } | null;
}

export interface CloseSyncConfig {
  targetSmartViewId?: string | null;
  targetSmartViewName?: string | null;
  additionalTags?: string[];
}

export function toCloseLeadParams(
  lead: InternalLead,
  customFieldValues?: Record<string, unknown>
): CloseLeadCreateParams {
  const contacts: CloseLeadCreateParams["contacts"] = [
    {
      name: `${lead.firstName} ${lead.lastName}`,
      title: lead.title || undefined,
      emails: lead.email ? [{ email: lead.email, type: "office" }] : [],
      phones: lead.phone ? [{ phone: lead.phone, type: "office" }] : [],
      urls: lead.linkedinUrl
        ? [{ url: lead.linkedinUrl, type: "linkedin" }]
        : [],
    },
  ];

  const companyBrief = sanitizeEnrichmentText(lead.companyBrief);
  const industry = sanitizeEnrichmentText(lead.industry);
  const companySize = sanitizeEnrichmentText(lead.companySize);
  const companyLocation = sanitizeEnrichmentText(lead.companyLocation);
  const companyDescription = sanitizeEnrichmentText(lead.companyDescription);
  const seniority = sanitizeEnrichmentText(lead.seniority);
  const email = sanitizeEnrichmentText(lead.email);
  const phone = sanitizeEnrichmentText(lead.phone);
  const linkedinUrl = sanitizeEnrichmentText(lead.linkedinUrl);
  const companyDomain = sanitizeEnrichmentText(lead.companyDomain);
  const icpScoreReasoning = sanitizeEnrichmentText(lead.icpScoreReasoning);
  const timingReasoning = sanitizeEnrichmentText(lead.timingReasoning);
  const contactBrief = sanitizeEnrichmentText(lead.contactBrief);
  const competitiveIntel = sanitizeEnrichmentText(lead.competitiveIntel);
  const recommendedAngle = sanitizeEnrichmentText(lead.recommendedAngle);

  // Build a rich description from enrichment data
  const descriptionParts: string[] = [];
  if (companyBrief) descriptionParts.push(companyBrief);
  if (industry) descriptionParts.push(`Industry: ${industry}`);
  if (companySize) descriptionParts.push(`Size: ${companySize} employees`);
  if (companyLocation) descriptionParts.push(`Location: ${companyLocation}`);

  // Use mapped custom fields if available, fallback to legacy keys
  const custom = customFieldValues || {
    icp_score: lead.icpScore,
    timing_score: lead.timingScore,
    lead_status: lead.status,
    source: lead.source,
    seniority,
    contact_email: email,
    contact_phone: phone,
    contact_linkedin: linkedinUrl,
    company_domain: companyDomain,
    company_size: lead.companySize,
    industry: lead.industry,
    company_location: lead.companyLocation,
    company_description: companyDescription,
    icp_reasoning: icpScoreReasoning,
    timing_reasoning: timingReasoning,
    company_brief: companyBrief,
    contact_brief: contactBrief,
    competitive_intel: competitiveIntel,
    pain_signals: lead.painSignals,
    outreach_angle: recommendedAngle,
    apollo_person_id: lead.apolloPersonId,
    apollo_org_id: lead.apolloOrgId,
  };

  return {
    name: lead.companyName,
    url: lead.companyDomain
      ? `https://${lead.companyDomain}`
      : undefined,
    description: descriptionParts.join("\n") || companyDescription || undefined,
    contacts,
    custom,
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, "");
}

function normalizeUrl(url: string): string {
  return url.trim().toLowerCase();
}

function mergeUniqueByKey<T>(
  existing: T[],
  incoming: T[] | undefined,
  keyFn: (item: T) => string
): T[] {
  if (!incoming || incoming.length === 0) return existing;
  const merged = [...existing];
  const seen = new Set(existing.map((item) => keyFn(item)).filter(Boolean));

  for (const item of incoming) {
    const key = keyFn(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }

  return merged;
}

function buildLeadContactInput(lead: InternalLead): CloseContactInput {
  const fullName = `${lead.firstName} ${lead.lastName}`.trim();

  const contact: CloseContactInput = {
    name: fullName || lead.email?.trim() || "Unknown Contact",
  };

  if (lead.title?.trim()) {
    contact.title = lead.title.trim();
  }
  if (lead.email?.trim()) {
    contact.emails = [{ email: lead.email.trim(), type: "office" }];
  }
  if (lead.phone?.trim()) {
    contact.phones = [{ phone: lead.phone.trim(), type: "office" }];
  }
  if (lead.linkedinUrl?.trim()) {
    contact.urls = [{ url: lead.linkedinUrl.trim(), type: "linkedin" }];
  }

  return contact;
}

function findMatchingContact(contacts: CloseContact[], lead: InternalLead): CloseContact | null {
  const email = lead.email?.trim().toLowerCase();
  if (email) {
    const byEmail = contacts.find((contact) =>
      contact.emails.some((entry) => normalizeEmail(entry.email) === email)
    );
    if (byEmail) return byEmail;
  }

  const linkedinUrl = lead.linkedinUrl?.trim().toLowerCase();
  if (linkedinUrl) {
    const byLinkedin = contacts.find((contact) =>
      contact.urls.some((entry) => normalizeUrl(entry.url) === linkedinUrl)
    );
    if (byLinkedin) return byLinkedin;
  }

  const fullName = `${lead.firstName} ${lead.lastName}`.trim().toLowerCase();
  if (fullName) {
    const byName = contacts.find(
      (contact) => contact.name?.trim().toLowerCase() === fullName
    );
    if (byName) return byName;
  }

  return null;
}

async function ensureLeadContactOnCloseLead(
  closeLeadId: string,
  lead: InternalLead
): Promise<void> {
  const desiredContact = buildLeadContactInput(lead);
  const hasContactData =
    (desiredContact.emails?.length || 0) > 0 ||
    (desiredContact.phones?.length || 0) > 0 ||
    (desiredContact.urls?.length || 0) > 0 ||
    !!desiredContact.name;

  if (!hasContactData) return;

  const closeLead = await getLeadById(closeLeadId);
  const existingContact = findMatchingContact(closeLead.contacts || [], lead);

  if (!existingContact) {
    await createContact({
      lead_id: closeLeadId,
      ...desiredContact,
    });
    return;
  }

  const updatePayload: CloseContactUpdateParams = {};

  if (desiredContact.name && desiredContact.name !== existingContact.name) {
    updatePayload.name = desiredContact.name;
  }

  if (
    desiredContact.title &&
    desiredContact.title !== (existingContact.title || undefined)
  ) {
    updatePayload.title = desiredContact.title;
  }

  if (desiredContact.emails?.length) {
    const merged = mergeUniqueByKey(
      existingContact.emails || [],
      desiredContact.emails,
      (item) => normalizeEmail(item.email)
    );
    if (merged.length !== (existingContact.emails || []).length) {
      updatePayload.emails = merged;
    }
  }

  if (desiredContact.phones?.length) {
    const merged = mergeUniqueByKey(
      existingContact.phones || [],
      desiredContact.phones,
      (item) => normalizePhone(item.phone)
    );
    if (merged.length !== (existingContact.phones || []).length) {
      updatePayload.phones = merged;
    }
  }

  if (desiredContact.urls?.length) {
    const merged = mergeUniqueByKey(
      existingContact.urls || [],
      desiredContact.urls,
      (item) => normalizeUrl(item.url)
    );
    if (merged.length !== (existingContact.urls || []).length) {
      updatePayload.urls = merged;
    }
  }

  if (Object.keys(updatePayload).length > 0) {
    await updateContact(existingContact.id, updatePayload);
  }
}

// ============================================================
// Build Intelligence Note
// ============================================================

function formatStructuredValue(value: unknown): string | null {
  if (typeof value === "string") {
    return sanitizeEnrichmentText(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => formatStructuredValue(item))
      .filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(", ") : null;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => {
        const formatted = formatStructuredValue(item);
        if (!formatted) return null;
        return `${key}: ${formatted}`;
      })
      .filter((part): part is string => Boolean(part));
    return entries.length > 0 ? entries.join(", ") : null;
  }
  return null;
}

function parseStructuredItems(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => formatStructuredValue(item))
        .filter((item): item is string => Boolean(item));
    }
    const formatted = formatStructuredValue(parsed);
    return formatted ? [formatted] : [];
  } catch {
    const clean = sanitizeEnrichmentText(raw);
    return clean ? [clean] : [];
  }
}

function buildIntelligenceNote(lead: InternalLead): string {
  const sections: string[] = [];
  const cleanCompanyBrief = sanitizeEnrichmentText(lead.companyBrief);
  const cleanIcpReasoning = sanitizeEnrichmentText(lead.icpScoreReasoning);
  const cleanRecommendedAngle = sanitizeEnrichmentText(lead.recommendedAngle);
  const cleanContactBrief = sanitizeEnrichmentText(lead.contactBrief);
  const cleanCompetitiveIntel = sanitizeEnrichmentText(lead.competitiveIntel);
  const cleanTimingReasoning = sanitizeEnrichmentText(lead.timingReasoning);
  const painSignals = parseStructuredItems(lead.painSignals);
  const triggerEvents = parseStructuredItems(lead.triggerEvents);
  const techStack = parseStructuredItems(lead.techStack);
  const recentNews = parseStructuredItems(lead.recentNews);
  const jobPostings = parseStructuredItems(lead.jobPostings);
  const socialActivity = parseStructuredItems(lead.socialActivity);
  const websiteContent = parseStructuredItems(lead.websiteContent);

  sections.push(`=== Lead Engine Intelligence Report ===`);
  sections.push(`Lead: ${lead.firstName} ${lead.lastName} — ${lead.title || "Unknown Title"}`);
  sections.push(`Company: ${lead.companyName}`);
  sections.push(`ICP Score: ${lead.icpScore != null ? Math.round(lead.icpScore) : "N/A"}/100 (${lead.timingScore || "unscored"})`);
  sections.push("");

  if (cleanCompanyBrief) {
    sections.push(`--- Company Brief ---`);
    sections.push(cleanCompanyBrief);
    sections.push("");
  }

  if (cleanIcpReasoning) {
    sections.push(`--- Scoring Reasoning ---`);
    sections.push(cleanIcpReasoning);
    sections.push("");
  }

  if (cleanRecommendedAngle) {
    sections.push(`--- Recommended Approach ---`);
    sections.push(cleanRecommendedAngle);
    sections.push("");
  }

  if (painSignals.length > 0) {
    sections.push(`--- Pain Signals ---`);
    painSignals.forEach((signal) => sections.push(`• ${signal}`));
    sections.push("");
  }

  if (cleanContactBrief) {
    sections.push(`--- Contact Brief ---`);
    sections.push(cleanContactBrief);
    sections.push("");
  }

  if (cleanCompetitiveIntel) {
    sections.push(`--- Competitive Intel ---`);
    sections.push(cleanCompetitiveIntel);
    sections.push("");
  }

  if (triggerEvents.length > 0) {
    sections.push(`--- Trigger Events ---`);
    triggerEvents.forEach((event) => sections.push(`• ${event}`));
    sections.push("");
  }

  if (techStack.length > 0) {
    sections.push(`--- Tech Stack ---`);
    sections.push(techStack.join(", "));
    sections.push("");
  }

  if (recentNews.length > 0) {
    sections.push(`--- Recent News ---`);
    recentNews.forEach((news) => sections.push(`• ${news}`));
    sections.push("");
  }

  if (jobPostings.length > 0) {
    sections.push(`--- Job Postings ---`);
    jobPostings.forEach((job) => sections.push(`• ${job}`));
    sections.push("");
  }

  if (socialActivity.length > 0) {
    sections.push(`--- Social Activity ---`);
    socialActivity.forEach((activity) => sections.push(`• ${activity}`));
    sections.push("");
  }

  if (websiteContent.length > 0) {
    sections.push(`--- Website Content ---`);
    const websiteSummary = websiteContent.join(" | ");
    sections.push(websiteSummary.length > 2000 ? `${websiteSummary.slice(0, 2000)}...` : websiteSummary);
    sections.push("");
  }

  if (cleanTimingReasoning) {
    sections.push(`--- Timing Assessment ---`);
    sections.push(cleanTimingReasoning);
    sections.push("");
  }

  sections.push(`--- Source ---`);
  sections.push(`Generated by Lead Engine on ${new Date().toLocaleDateString()}`);

  return sections.join("\n");
}

function hasIntelligenceNoteContent(lead: InternalLead): boolean {
  if (
    sanitizeEnrichmentText(lead.companyBrief) ||
    sanitizeEnrichmentText(lead.contactBrief) ||
    sanitizeEnrichmentText(lead.competitiveIntel) ||
    sanitizeEnrichmentText(lead.recommendedAngle) ||
    sanitizeEnrichmentText(lead.icpScoreReasoning) ||
    sanitizeEnrichmentText(lead.timingReasoning)
  ) {
    return true;
  }

  return [
    lead.painSignals,
    lead.triggerEvents,
    lead.techStack,
    lead.recentNews,
    lead.jobPostings,
    lead.socialActivity,
    lead.websiteContent,
  ].some((raw) => parseStructuredItems(raw).length > 0);
}

function parseTagsSetting(raw: string | null | undefined): string[] {
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return [...new Set(parsed.map((tag) => String(tag).trim()).filter(Boolean))];
    }
  } catch {
    // Fall back to comma-separated parsing.
  }

  return [...new Set(raw.split(",").map((tag) => tag.trim()).filter(Boolean))];
}

export async function loadCloseSyncConfig(): Promise<CloseSyncConfig> {
  const settings = await prisma.systemSetting.findMany({
    where: {
      key: {
        in: [
          "close_sync_target_smart_view_id",
          "close_sync_target_smart_view_name",
          "close_sync_default_tags",
        ],
      },
    },
    select: { key: true, value: true },
  });

  const map = new Map(settings.map((setting) => [setting.key, setting.value]));

  const targetSmartViewId = map.get("close_sync_target_smart_view_id") || null;
  let targetSmartViewName = map.get("close_sync_target_smart_view_name") || null;

  if (targetSmartViewId && !targetSmartViewName) {
    try {
      const views = await listSmartViews();
      targetSmartViewName =
        views.find((view) => view.id === targetSmartViewId)?.name || null;
    } catch {
      // Non-critical: sync can proceed without resolved name.
    }
  }

  const additionalTags = parseTagsSetting(map.get("close_sync_default_tags"));

  return {
    targetSmartViewId,
    targetSmartViewName,
    additionalTags,
  };
}

// ============================================================
// Find Existing Close Lead (dedup)
// ============================================================

export async function findExistingCloseLead(
  companyName: string,
  domain?: string | null
): Promise<CloseLead | null> {
  try {
    // Search by company name first
    const query = domain
      ? `lead_url:"${domain}" OR company:"${companyName}"`
      : `company:"${companyName}"`;
    const results = await searchLeads(query, { limit: 1 });
    if (results.data.length > 0) return results.data[0];
    return null;
  } catch {
    // If search fails, proceed without dedup
    return null;
  }
}

// ============================================================
// Sync a Single Lead to Close CRM
// ============================================================

export interface SyncResult {
  closeLeadId: string;
  action: "created" | "updated";
  noteId?: string;
  appliedTags: string[];
  targetSmartViewName?: string | null;
}

export async function syncLeadToClose(
  lead: InternalLead,
  syncConfig?: CloseSyncConfig
): Promise<SyncResult> {
  // Try to load custom field map for rich metadata sync
  let customFieldValues: Record<string, unknown> | undefined;
  let appliedTags: string[] = [];

  // Compute tags even if custom field setup fails.
  try {
    const { buildAutoTags } = await import("./close-setup");
    appliedTags = buildAutoTags(lead, {
      additionalTags: syncConfig?.additionalTags,
    });
  } catch {
    appliedTags = [];
  }

  // Try to use mapped custom fields for rich metadata sync.
  try {
    const { ensureCustomFields, buildCustomFieldValues } = await import("./close-setup");
    const fieldMap = await ensureCustomFields();
    customFieldValues = buildCustomFieldValues(lead, fieldMap, {
      targetSmartViewName: syncConfig?.targetSmartViewName || null,
      additionalTags: syncConfig?.additionalTags,
    });
  } catch {
    // close-setup not available or fields not configured — use legacy keys
  }

  let closeLeadId = lead.closeLeadId;
  let action: "created" | "updated";

  if (closeLeadId) {
    // Update existing Close lead
    const params = toCloseLeadParams(lead, customFieldValues);
    await updateLead(closeLeadId, {
      name: params.name,
      url: params.url,
      description: params.description,
      custom: params.custom,
    });
    action = "updated";
  } else {
    // Check if lead already exists in Close (dedup by company)
    const existing = await findExistingCloseLead(lead.companyName, lead.companyDomain);
    if (existing) {
      closeLeadId = existing.id;
      // Update with our enrichment data
      const params = toCloseLeadParams(lead, customFieldValues);
      await updateLead(closeLeadId, {
        description: params.description,
        custom: params.custom,
      });
      action = "updated";
    } else {
      // Create new lead in Close
      const params = toCloseLeadParams(lead, customFieldValues);
      const closeLead = await createLead(params);
      closeLeadId = closeLead.id;
      action = "created";
    }
  }

  if (!closeLeadId) {
    throw new Error("Close lead ID missing after sync");
  }

  await ensureLeadContactOnCloseLead(closeLeadId, lead);

  // Add intelligence note with enrichment data
  let noteId: string | undefined;
  if (hasIntelligenceNoteContent(lead)) {
    const noteText = buildIntelligenceNote(lead);
    const note = await createNote(closeLeadId, noteText);
    noteId = note.id;
  }

  // Create task for hot + enriched leads
  if (lead.timingScore === "hot" && action === "created") {
    try {
      const { createHotLeadTask } = await import("./close-setup");
      await createHotLeadTask(
        closeLeadId,
        `${lead.firstName} ${lead.lastName}`,
        lead.companyName
      );
    } catch {
      // Non-critical
    }
  }

  return {
    closeLeadId,
    action,
    noteId,
    appliedTags,
    targetSmartViewName: syncConfig?.targetSmartViewName || null,
  };
}

// ============================================================
// Batch Sync Leads to Close CRM
// ============================================================

export interface BatchSyncProgress {
  phase: "SYNCING" | "COMPLETE" | "FAILED";
  total: number;
  synced: number;
  created: number;
  updated: number;
  errors: Array<{ leadId: string; message: string }>;
  logs: Array<{ ts: string; msg: string; type: "info" | "success" | "error" | "warn" }>;
}

export async function batchSyncToClose(
  leadIds: string[],
  userId: string,
  jobId: string,
  syncConfig?: CloseSyncConfig
): Promise<void> {
  const effectiveSyncConfig = syncConfig || (await loadCloseSyncConfig());

  const progress: BatchSyncProgress = {
    phase: "SYNCING",
    total: leadIds.length,
    synced: 0,
    created: 0,
    updated: 0,
    errors: [],
    logs: [],
  };

  const addLog = (msg: string, type: BatchSyncProgress["logs"][0]["type"] = "info") => {
    progress.logs.push({ ts: new Date().toISOString(), msg, type });
  };

  const updateJob = async () => {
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
  };

  try {
    addLog(`Batch Close CRM sync started for ${leadIds.length} leads`);
    if (effectiveSyncConfig.targetSmartViewName) {
      addLog(`Target Smart View: ${effectiveSyncConfig.targetSmartViewName}`);
    }
    if (effectiveSyncConfig.additionalTags && effectiveSyncConfig.additionalTags.length > 0) {
      addLog(`Applying default tags: ${effectiveSyncConfig.additionalTags.join(", ")}`);
    }
    await updateJob();

    for (let i = 0; i < leadIds.length; i++) {
      const leadId = leadIds[i];
      const lead = await prisma.lead.findUnique({ where: { id: leadId } });

      if (!lead) {
        addLog(`Lead ${i + 1}/${leadIds.length}: not found, skipping`, "warn");
        continue;
      }

      const leadName = `${lead.firstName} ${lead.lastName}`;
      const companyName = lead.companyName;

      try {
        addLog(`Syncing ${i + 1}/${leadIds.length}: ${leadName} (${companyName})...`);
        await updateJob();

        const result = await syncLeadToClose(
          lead as InternalLead,
          effectiveSyncConfig
        );
        const serializedTags =
          result.appliedTags.length > 0
            ? JSON.stringify(result.appliedTags)
            : null;

        // Close lead IDs can be shared by multiple contacts from the same company.
        // Our schema enforces unique closeLeadId, so only the first local lead can store it.
        let closeLeadLinkedOnRecord = true;
        const existingOwner = await prisma.lead.findFirst({
          where: {
            closeLeadId: result.closeLeadId,
            id: { not: leadId },
          },
          select: { id: true },
        });

        if (existingOwner) {
          closeLeadLinkedOnRecord = false;
          await prisma.lead.update({
            where: { id: leadId },
            data: {
              closeSyncedAt: new Date(),
              closeTags: serializedTags,
            },
          });
          addLog(
            `Shared Close lead ${result.closeLeadId} already linked to another record; marked synced without storing closeLeadId for ${leadName}`,
            "warn"
          );
        } else {
          await prisma.lead.update({
            where: { id: leadId },
            data: {
              closeLeadId: result.closeLeadId,
              closeSyncedAt: new Date(),
              closeTags: serializedTags,
            },
          });
        }

        // Log activity
        await prisma.activity.create({
          data: {
            leadId,
            userId,
            type: "CRM_SYNCED",
            title: `Synced to Close CRM (${result.action})`,
            description: `${leadName} at ${companyName} — Close ID: ${result.closeLeadId}`,
            metadata: JSON.stringify({
              closeLeadId: result.closeLeadId,
              action: result.action,
              syncType: result.action,
              noteId: result.noteId,
              closeLeadLinkedOnRecord,
              appliedTags: result.appliedTags,
              targetSmartViewName: result.targetSmartViewName || null,
              batch: true,
            }),
          },
        });

        progress.synced++;
        if (result.action === "created") progress.created++;
        else progress.updated++;

        addLog(
          `Synced ${progress.synced}/${leadIds.length}: ${leadName} (${companyName}) — ${result.action}`,
          "success"
        );
        await updateJob();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Sync failed";
        progress.errors.push({ leadId, message });

        // Handle rate limiting with backoff
        if (err instanceof CloseRateLimitError) {
          const waitSec = Math.ceil(err.retryAfterMs / 1000);
          addLog(`Rate limited — waiting ${waitSec}s before retry...`, "warn");
          await new Promise((resolve) => setTimeout(resolve, err.retryAfterMs));
          i--; // Retry this lead
          continue;
        }

        addLog(`Error syncing ${leadName} (${companyName}): ${message}`, "error");
        await updateJob();
      }
    }

    progress.phase = "COMPLETE";
    addLog(
      `Batch sync complete: ${progress.synced} synced (${progress.created} created, ${progress.updated} updated), ${progress.errors.length} errors`,
      "success"
    );
    await updateJob();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Batch sync failed";
    progress.phase = "FAILED";
    progress.errors.push({ leadId: "", message });
    addLog(`Batch sync failed: ${message}`, "error");
    await updateJob();
    throw error;
  }
}

// ============================================================
// Reverse Sync: Pull updates from Close back to Overlord
// ============================================================

export interface ReverseSyncProgress {
  phase: "FETCHING" | "COMPARING" | "COMPLETE" | "FAILED";
  total: number;
  checked: number;
  updated: number;
  statusChanges: number;
  errors: Array<{ leadId: string; message: string }>;
  logs: Array<{ ts: string; msg: string; type: "info" | "success" | "error" | "warn" }>;
}

export async function reverseSync(jobId: string): Promise<void> {
  const progress: ReverseSyncProgress = {
    phase: "FETCHING",
    total: 0,
    checked: 0,
    updated: 0,
    statusChanges: 0,
    errors: [],
    logs: [],
  };

  const addLog = (msg: string, type: ReverseSyncProgress["logs"][0]["type"] = "info") => {
    progress.logs.push({ ts: new Date().toISOString(), msg, type });
  };

  const updateJob = async () => {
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
  };

  try {
    // Get all leads synced to Close
    const syncedLeads = await prisma.lead.findMany({
      where: { closeLeadId: { not: null } },
      select: {
        id: true,
        closeLeadId: true,
        closeSyncedAt: true,
        closeTags: true,
        status: true,
        firstName: true,
        lastName: true,
        companyName: true,
      },
    });

    progress.total = syncedLeads.length;
    addLog(`Reverse sync starting for ${syncedLeads.length} synced leads`);
    await updateJob();

    if (syncedLeads.length === 0) {
      progress.phase = "COMPLETE";
      addLog("No synced leads to check", "success");
      await updateJob();
      return;
    }

    // Load Close lead status mapping
    const statusMapping = await prisma.systemSetting.findUnique({
      where: { key: "close_status_mapping" },
    });
    let statusMap: Record<string, string> = {};
    if (statusMapping?.value) {
      try {
        statusMap = JSON.parse(statusMapping.value);
      } catch {
        statusMap = {};
      }
    }

    let tagFieldId: string | null = null;
    try {
      const { getFieldMap } = await import("./close-setup");
      const fieldMap = await getFieldMap();
      tagFieldId = fieldMap?.tags || null;
    } catch {
      tagFieldId = null;
    }

    progress.phase = "COMPARING";
    await updateJob();

    for (const lead of syncedLeads) {
      try {
        const closeLead = await getLeadById(lead.closeLeadId!);
        progress.checked++;

        const updates: Record<string, unknown> = {};
        const changes: string[] = [];

        // Check status change
        const mappedStatus = mapCloseStatusToInternalStatus(
          closeLead.status_id,
          closeLead.status_label,
          statusMap
        );
        if (mappedStatus && mappedStatus !== lead.status) {
          updates.status = mappedStatus;
          changes.push(`status: ${lead.status} → ${mappedStatus}`);
          progress.statusChanges++;
        }

        const closeTags = extractCloseTags(closeLead.custom, tagFieldId);
        const serializedCloseTags =
          closeTags.length > 0 ? JSON.stringify(closeTags) : null;
        if (serializedCloseTags !== (lead.closeTags ?? null)) {
          updates.closeTags = serializedCloseTags;
          changes.push("tags: refreshed from Close");
        }

        if (Object.keys(updates).length > 0) {
          await prisma.lead.update({
            where: { id: lead.id },
            data: {
              ...updates,
              closeSyncedAt: new Date(),
            },
          });

          await prisma.activity.create({
            data: {
              leadId: lead.id,
              type: "CRM_SYNCED",
              title: "Reverse sync from Close CRM",
              description: `Updated: ${changes.join(", ")}`,
              metadata: JSON.stringify({
                direction: "reverse",
                changes,
                closeTags,
              }),
            },
          });

          progress.updated++;
          addLog(
            `Updated ${lead.firstName} ${lead.lastName} (${lead.companyName}): ${changes.join(", ")}`,
            "success"
          );
        } else {
          // Just update sync timestamp
          await prisma.lead.update({
            where: { id: lead.id },
            data: { closeSyncedAt: new Date() },
          });
        }

        // Log progress periodically
        if (progress.checked % 10 === 0) {
          addLog(`Checked ${progress.checked}/${progress.total} leads...`);
          await updateJob();
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Check failed";

        if (err instanceof CloseRateLimitError) {
          addLog(`Rate limited — waiting ${Math.ceil(err.retryAfterMs / 1000)}s...`, "warn");
          await new Promise((r) => setTimeout(r, err.retryAfterMs));
          // Don't increment checked, will reprocess on next iteration
          continue;
        }

        progress.errors.push({ leadId: lead.id, message });
        addLog(`Error checking ${lead.firstName} ${lead.lastName}: ${message}`, "error");
      }
    }

    progress.phase = "COMPLETE";
    addLog(
      `Reverse sync complete: ${progress.checked} checked, ${progress.updated} updated, ${progress.statusChanges} status changes`,
      "success"
    );
    await updateJob();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Reverse sync failed";
    progress.phase = "FAILED";
    progress.errors.push({ leadId: "", message });
    addLog(`Reverse sync failed: ${message}`, "error");
    await updateJob();
    throw error;
  }
}
