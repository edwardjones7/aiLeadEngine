// ============================================================
// Close CRM Setup & Organization
// Custom fields, tags, smart views, and field mapping
// ============================================================

import { prisma } from "@/lib/prisma";
import {
  getCustomFields,
  createCustomField,
  updateCustomField,
  createSmartView,
  listSmartViews,
  createCloseTask,
  type CloseCustomField,
  type CloseSmartView,
} from "./close";
import { sanitizeEnrichmentText } from "./enrichment-quality";

export const PROJECT_OVERLORD_TAG = "source:lead-engine";

function mergeUniqueTags(...groups: Array<string[] | null | undefined>): string[] {
  const map = new Map<string, string>();

  for (const group of groups) {
    if (!group) continue;
    for (const raw of group) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!map.has(key)) {
        map.set(key, trimmed);
      }
    }
  }

  return Array.from(map.values());
}

export function ensureRequiredTags(tags: string[]): string[] {
  return mergeUniqueTags(tags, [PROJECT_OVERLORD_TAG]);
}

// ============================================================
// Types
// ============================================================

export interface CloseFieldMap {
  icp_score: string;
  timing: string;
  tags: string;
  tags_all: string;
  source: string;
  lead_status: string;
  batch: string;
  destination_smart_view: string;
  seniority: string;
  contact_email: string;
  contact_phone: string;
  contact_linkedin: string;
  company_domain: string;
  company_linkedin: string;
  company_size: string;
  industry: string;
  company_location: string;
  company_description: string;
  icp_reasoning: string;
  timing_reasoning: string;
  company_brief: string;
  contact_brief: string;
  competitive_intel: string;
  trigger_events: string;
  tech_stack: string;
  recent_news: string;
  job_postings: string;
  social_activity: string;
  website_content: string;
  enriched_at: string;
  apollo_person_id: string;
  apollo_org_id: string;
  pain_signals: string;
  outreach_angle: string;
}

interface InternalLeadForTags {
  icpScore?: number | null;
  timingScore?: string | null;
  source?: string;
  triggerEvents?: string | null;
  closeTags?: string | null;
  batch?: { name: string } | null;
  status?: string;
  enrichedAt?: Date | null;
}

// ============================================================
// Custom Field Definitions
// ============================================================

const KENDO_FIELDS: Array<{
  key: keyof CloseFieldMap;
  name: string;
  type: string;
  choices?: string[];
}> = [
  { key: "icp_score", name: "Lead Engine: ICP Score", type: "number" },
  {
    key: "timing",
    name: "Lead Engine: Timing",
    type: "choices",
    choices: ["Hot", "Warm", "Nurture"],
  },
  {
    key: "tags",
    name: "Lead Engine: Tags",
    type: "choices",
    choices: [
      "hot-lead", "warm-lead", "nurture",
      "icp-excellent", "icp-good", "icp-moderate",
      "source:apollo", "source:expansion", "source:import",
      "has-triggers", "enriched", "sequenced",
      PROJECT_OVERLORD_TAG,
    ],
  },
  { key: "tags_all", name: "Lead Engine: Tags (All)", type: "text" },
  { key: "source", name: "Lead Engine: Source", type: "text" },
  { key: "lead_status", name: "Lead Engine: Lead Status", type: "text" },
  { key: "batch", name: "Lead Engine: Batch", type: "text" },
  { key: "destination_smart_view", name: "Lead Engine: Destination Smart View", type: "text" },
  { key: "seniority", name: "Lead Engine: Seniority", type: "text" },
  { key: "contact_email", name: "Lead Engine: Contact Email", type: "text" },
  { key: "contact_phone", name: "Lead Engine: Contact Phone", type: "text" },
  { key: "contact_linkedin", name: "Lead Engine: Contact LinkedIn", type: "text" },
  { key: "company_domain", name: "Lead Engine: Company Domain", type: "text" },
  { key: "company_linkedin", name: "Lead Engine: Company LinkedIn", type: "text" },
  { key: "company_size", name: "Lead Engine: Company Size", type: "text" },
  { key: "industry", name: "Lead Engine: Industry", type: "text" },
  { key: "company_location", name: "Lead Engine: Company Location", type: "text" },
  { key: "company_description", name: "Lead Engine: Company Description", type: "text" },
  { key: "icp_reasoning", name: "Lead Engine: ICP Reasoning", type: "text" },
  { key: "timing_reasoning", name: "Lead Engine: Timing Reasoning", type: "text" },
  { key: "company_brief", name: "Lead Engine: Company Brief", type: "text" },
  { key: "contact_brief", name: "Lead Engine: Contact Brief", type: "text" },
  { key: "competitive_intel", name: "Lead Engine: Competitive Intel", type: "text" },
  { key: "trigger_events", name: "Lead Engine: Trigger Events", type: "text" },
  { key: "tech_stack", name: "Lead Engine: Tech Stack", type: "text" },
  { key: "recent_news", name: "Lead Engine: Recent News", type: "text" },
  { key: "job_postings", name: "Lead Engine: Job Postings", type: "text" },
  { key: "social_activity", name: "Lead Engine: Social Activity", type: "text" },
  { key: "website_content", name: "Lead Engine: Website Content", type: "text" },
  { key: "enriched_at", name: "Lead Engine: Enriched At", type: "text" },
  { key: "apollo_person_id", name: "Lead Engine: Apollo Person ID", type: "text" },
  { key: "apollo_org_id", name: "Lead Engine: Apollo Org ID", type: "text" },
  { key: "pain_signals", name: "Lead Engine: Pain Signals", type: "text" },
  { key: "outreach_angle", name: "Lead Engine: Outreach Angle", type: "text" },
];

// ============================================================
// Field Map Management
// ============================================================

export async function getFieldMap(): Promise<CloseFieldMap | null> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: "close_field_map" },
  });
  if (!setting) return null;
  try {
    return JSON.parse(setting.value) as CloseFieldMap;
  } catch {
    return null;
  }
}

export async function ensureCustomFields(): Promise<CloseFieldMap> {
  // Check cache first
  const cached = await getFieldMap();
  if (cached) {
    // Validate all fields exist
    const allPresent = KENDO_FIELDS.every(
      (f) => cached[f.key] && cached[f.key].startsWith("cf_")
    );
    if (allPresent) return cached;
  }

  // Fetch existing fields from Close
  const existing = await getCustomFields();
  const existingByName = new Map<string, CloseCustomField>();
  for (const field of existing) {
    existingByName.set(field.name, field);
  }

  // Create missing fields
  const fieldMap: Record<string, string> = {};
  for (const def of KENDO_FIELDS) {
    const existingField = existingByName.get(def.name);
    if (existingField) {
      fieldMap[def.key] = existingField.id;
    } else {
      const created = await createCustomField({
        name: def.name,
        type: def.type,
        ...(def.choices ? { choices: def.choices } : {}),
      });
      fieldMap[def.key] = created.id;
    }
  }

  // Cache the field map
  await prisma.systemSetting.upsert({
    where: { key: "close_field_map" },
    create: { key: "close_field_map", value: JSON.stringify(fieldMap) },
    update: { value: JSON.stringify(fieldMap) },
  });

  return fieldMap as unknown as CloseFieldMap;
}

// ============================================================
// Tag Builder
// ============================================================

export function buildAutoTags(
  lead: InternalLeadForTags,
  options?: { additionalTags?: string[] }
): string[] {
  const tags: string[] = [];

  // Timing tags
  if (lead.timingScore === "hot") tags.push("hot-lead");
  else if (lead.timingScore === "warm") tags.push("warm-lead");
  else if (lead.timingScore === "nurture") tags.push("nurture");

  // ICP tier tags
  if (lead.icpScore != null) {
    if (lead.icpScore >= 90) tags.push("icp-excellent");
    else if (lead.icpScore >= 75) tags.push("icp-good");
    else if (lead.icpScore >= 50) tags.push("icp-moderate");
  }

  // Source tags
  if (lead.source === "APOLLO_SEARCH") tags.push("source:apollo");
  else if (lead.source === "COMPANY_EXPANSION") tags.push("source:expansion");
  else if (lead.source === "MANUAL_IMPORT") tags.push("source:import");

  // Trigger events
  if (lead.triggerEvents) {
    try {
      const events = JSON.parse(lead.triggerEvents);
      if (Array.isArray(events) && events.length > 0) tags.push("has-triggers");
    } catch { /* skip */ }
  }

  // Status-based
  if (lead.enrichedAt) tags.push("enriched");
  if (lead.status === "SEQUENCED" || lead.status === "DEPLOYED") tags.push("sequenced");

  // Batch
  if (lead.batch?.name) {
    const batchTag = `batch:${lead.batch.name.slice(0, 30)}`;
    tags.push(batchTag);
  }

  // Manual tags
  if (lead.closeTags) {
    try {
      const manual = JSON.parse(lead.closeTags);
      if (Array.isArray(manual)) tags.push(...manual);
    } catch { /* skip */ }
  }

  if (options?.additionalTags) {
    tags.push(
      ...options.additionalTags
        .map((tag) => tag.trim())
        .filter(Boolean)
    );
  }

  return ensureRequiredTags(tags);
}

// ============================================================
// Build Custom Field Values for Close Lead
// ============================================================

interface InternalLeadFull extends InternalLeadForTags {
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
  seniority?: string | null;
  companyDomain?: string | null;
  companyLinkedinUrl?: string | null;
  companySize?: string | null;
  industry?: string | null;
  companyLocation?: string | null;
  companyDescription?: string | null;
  icpScoreReasoning?: string | null;
  timingReasoning?: string | null;
  companyBrief?: string | null;
  contactBrief?: string | null;
  competitiveIntel?: string | null;
  triggerEvents?: string | null;
  techStack?: string | null;
  recentNews?: string | null;
  jobPostings?: string | null;
  socialActivity?: string | null;
  websiteContent?: string | null;
  apolloPersonId?: string | null;
  apolloOrgId?: string | null;
  painSignals?: string | null;
  recommendedAngle?: string | null;
  enrichedAt?: Date | null;
}

function truncateText(value: string, maxLen = 4000): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 3)}...`;
}

function addTextField(
  custom: Record<string, unknown>,
  fieldId: string,
  value: string | null | undefined
) {
  if (!value) return;
  const clean = sanitizeEnrichmentText(value);
  if (!clean) return;
  custom[fieldId] = truncateText(clean);
}

function formatJsonItem(value: unknown): string | null {
  if (typeof value === "string") {
    return sanitizeEnrichmentText(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  if (Array.isArray(value)) {
    const parts = value
      .map((item) => formatJsonItem(item))
      .filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(", ") : null;
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, entryValue]) => {
        const formatted = formatJsonItem(entryValue);
        if (!formatted) return null;
        return `${key}: ${formatted}`;
      })
      .filter((part): part is string => Boolean(part));

    return entries.length > 0 ? entries.join(", ") : null;
  }

  return null;
}

function parseJsonField(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      const parts = parsed
        .map((item) => formatJsonItem(item))
        .filter((part): part is string => Boolean(part));
      return parts.length > 0 ? parts.join("; ") : null;
    }
    if (parsed && typeof parsed === "object") {
      return formatJsonItem(parsed);
    }
  } catch {
    // fall back to raw string
  }
  return sanitizeEnrichmentText(value);
}

export function buildCustomFieldValues(
  lead: InternalLeadFull,
  fieldMap: CloseFieldMap,
  options?: {
    targetSmartViewName?: string | null;
    additionalTags?: string[];
  }
): Record<string, unknown> {
  const custom: Record<string, unknown> = {};

  if (lead.icpScore != null) {
    custom[fieldMap.icp_score] = lead.icpScore;
  }

  if (lead.timingScore) {
    const timingMap: Record<string, string> = {
      hot: "Hot",
      warm: "Warm",
      nurture: "Nurture",
    };
    custom[fieldMap.timing] = timingMap[lead.timingScore] || lead.timingScore;
  }

  const baseTags = buildAutoTags(lead);
  const tags = buildAutoTags(lead, {
    additionalTags: options?.additionalTags,
  });
  if (tags.length > 0) {
    if (baseTags.length > 0) {
      custom[fieldMap.tags] = baseTags[0];
    }
    custom[fieldMap.tags_all] = tags.join(", ");
  }

  if (lead.source) {
    custom[fieldMap.source] = lead.source;
  }

  if (lead.status) {
    custom[fieldMap.lead_status] = lead.status;
  }

  if (lead.batch?.name) {
    custom[fieldMap.batch] = lead.batch.name;
  }

  const destinationSmartView = sanitizeEnrichmentText(
    options?.targetSmartViewName
  );
  if (destinationSmartView) {
    custom[fieldMap.destination_smart_view] = truncateText(destinationSmartView);
  }

  addTextField(custom, fieldMap.seniority, lead.seniority);
  addTextField(custom, fieldMap.contact_email, lead.email);
  addTextField(custom, fieldMap.contact_phone, lead.phone);
  addTextField(custom, fieldMap.contact_linkedin, lead.linkedinUrl);
  addTextField(custom, fieldMap.company_domain, lead.companyDomain);
  addTextField(custom, fieldMap.company_linkedin, lead.companyLinkedinUrl);
  addTextField(custom, fieldMap.company_size, lead.companySize);
  addTextField(custom, fieldMap.industry, lead.industry);
  addTextField(custom, fieldMap.company_location, lead.companyLocation);
  addTextField(custom, fieldMap.company_description, lead.companyDescription);
  addTextField(custom, fieldMap.icp_reasoning, lead.icpScoreReasoning);
  addTextField(custom, fieldMap.timing_reasoning, lead.timingReasoning);
  addTextField(custom, fieldMap.company_brief, lead.companyBrief);
  addTextField(custom, fieldMap.contact_brief, lead.contactBrief);
  addTextField(custom, fieldMap.competitive_intel, lead.competitiveIntel);
  addTextField(custom, fieldMap.trigger_events, parseJsonField(lead.triggerEvents));
  addTextField(custom, fieldMap.tech_stack, parseJsonField(lead.techStack));
  addTextField(custom, fieldMap.recent_news, parseJsonField(lead.recentNews));
  addTextField(custom, fieldMap.job_postings, parseJsonField(lead.jobPostings));
  addTextField(custom, fieldMap.social_activity, parseJsonField(lead.socialActivity));
  addTextField(custom, fieldMap.website_content, parseJsonField(lead.websiteContent));
  addTextField(custom, fieldMap.apollo_person_id, lead.apolloPersonId);
  addTextField(custom, fieldMap.apollo_org_id, lead.apolloOrgId);

  if (lead.enrichedAt) {
    custom[fieldMap.enriched_at] = lead.enrichedAt.toISOString();
  }

  if (lead.painSignals) {
    try {
      const signals = JSON.parse(lead.painSignals);
      if (Array.isArray(signals)) {
        const formatted = signals
          .map((signal) => formatJsonItem(signal))
          .filter((part): part is string => Boolean(part));
        if (formatted.length > 0) {
          custom[fieldMap.pain_signals] = truncateText(formatted.join("; "));
        }
      }
    } catch {
      const clean = sanitizeEnrichmentText(lead.painSignals);
      if (clean) {
        custom[fieldMap.pain_signals] = truncateText(clean);
      }
    }
  }

  const cleanRecommended = sanitizeEnrichmentText(lead.recommendedAngle);
  if (cleanRecommended) {
    custom[fieldMap.outreach_angle] = truncateText(cleanRecommended);
  }

  return custom;
}

// ============================================================
// Smart Views
// ============================================================

const DEFAULT_SMART_VIEWS = [
  {
    name: "Lead Engine",
    query: 'custom."Lead Engine: Lead Status" = "ENRICHED"',
  },
  {
    name: "Lead Engine: Hot Leads",
    query: 'custom."Lead Engine: Timing" = "Hot"',
  },
  {
    name: "Lead Engine: High ICP (90+)",
    query: 'custom."Lead Engine: ICP Score" >= 90',
  },
  {
    name: "Lead Engine: Recently Synced (7d)",
    query: "date_updated > 7 days ago",
  },
  {
    name: "Lead Engine: Needs Follow-up",
    query: 'custom."Lead Engine: Timing" in ("Hot","Warm") AND last_activity > 7 days ago',
  },
];

export async function ensureSmartViews(): Promise<CloseSmartView[]> {
  const existing = await listSmartViews();
  const existingNames = new Set(existing.map((v) => v.name));

  const created: CloseSmartView[] = [];
  for (const def of DEFAULT_SMART_VIEWS) {
    if (existingNames.has(def.name)) {
      const match = existing.find((v) => v.name === def.name);
      if (match) created.push(match);
      continue;
    }
    const view = await createSmartView({
      name: def.name,
      query: def.query,
    });
    created.push(view);
  }

  // Cache IDs
  const viewMap = created.map((v) => ({ id: v.id, name: v.name }));
  await prisma.systemSetting.upsert({
    where: { key: "close_smart_views" },
    create: { key: "close_smart_views", value: JSON.stringify(viewMap) },
    update: { value: JSON.stringify(viewMap) },
  });

  return created;
}

// ============================================================
// Update Tag Choices in Close
// ============================================================

export async function updateTagChoices(newTags: string[]): Promise<void> {
  const fieldMap = await getFieldMap();
  if (!fieldMap) throw new Error("Close custom fields not set up yet");

  await updateCustomField(fieldMap.tags, { choices: ensureRequiredTags(newTags) });
}

// ============================================================
// Create Task for Hot Lead
// ============================================================

export async function createHotLeadTask(
  closeLeadId: string,
  leadName: string,
  companyName: string
): Promise<void> {
  try {
    await createCloseTask({
      lead_id: closeLeadId,
      text: `Review hot lead: ${leadName} at ${companyName} — enriched by Lead Engine`,
      date: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split("T")[0], // Tomorrow
    });
  } catch (err) {
    // Non-critical: log but don't fail the sync
    console.error("Failed to create Close task:", err);
  }
}

// ============================================================
// Full Setup
// ============================================================

export async function runCloseSetup(): Promise<{
  fieldMap: CloseFieldMap;
  smartViews: CloseSmartView[];
}> {
  const fieldMap = await ensureCustomFields();
  const smartViews = await ensureSmartViews();
  return { fieldMap, smartViews };
}
