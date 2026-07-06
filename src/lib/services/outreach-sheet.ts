import type { Lead } from "@prisma/client";
import { getSystemSetting } from "./discovery";

// ============================================================
// Outreach Sheet Service
// ============================================================
// Pushes a lead into the "Elenos Outreach" Google Sheet (Prospects tab)
// for cold calling. The sheet is written to via a Google Apps Script
// web-app webhook — see ONBOARDING_SETUP.md §12 for the one-time setup.
//
// Row layout mirrors the Prospects tab header exactly:
// Status | Business Name | Owner/Contact | Phone | Email | Website URL |
// City | State | Vertical | Pain Signal | Signal Source | Priority |
// Prospect Notes | Touch # | First Touch | Last Touch | Channel |
// Outcome | Objection | Stage | Next Step | Next Step Date | Activity Notes

const PROSPECTS_TAB = "Prospects";

// Activity type logged when a lead lands on the call list
export const OUTREACH_PUSH_ACTIVITY_TYPE = "OUTREACH_SHEET_PUSHED";

// ============================================================
// Config
// ============================================================

export interface OutreachSheetConfig {
  webhookUrl: string;
  secret: string | null;
}

export async function loadOutreachSheetConfig(): Promise<OutreachSheetConfig | null> {
  const webhookUrl = await getSystemSetting("outreachSheetWebhookUrl");
  if (!webhookUrl) return null;
  const secret = await getSystemSetting("outreachSheetSecret");
  return { webhookUrl, secret };
}

// ============================================================
// Field helpers
// ============================================================

const STATE_ABBREVIATIONS: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR",
  california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID",
  illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS",
  kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM",
  "new york": "NY", "north carolina": "NC", "north dakota": "ND",
  ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA",
  "rhode island": "RI", "south carolina": "SC", "south dakota": "SD",
  tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV",
  wisconsin: "WI", wyoming: "WY", "district of columbia": "DC",
};

/**
 * Split a location like "Blackwood, New Jersey, United States" or
 * "Cherry Hill, NJ" into { city, state } with a 2-letter state code.
 */
export function parseCityState(location: string | null): {
  city: string;
  state: string;
} {
  if (!location) return { city: "", state: "" };
  const parts = location
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { city: "", state: "" };
  if (parts.length === 1) {
    const only = parts[0];
    if (/^[A-Za-z]{2}$/.test(only)) return { city: "", state: only.toUpperCase() };
    const abbr = STATE_ABBREVIATIONS[only.toLowerCase()];
    return abbr ? { city: "", state: abbr } : { city: only, state: "" };
  }

  const city = parts[0];
  // State is usually the second segment; trailing segments are country.
  for (const part of parts.slice(1)) {
    if (/^[A-Za-z]{2}$/.test(part)) return { city, state: part.toUpperCase() };
    const abbr = STATE_ABBREVIATIONS[part.toLowerCase()];
    if (abbr) return { city, state: abbr };
  }
  return { city, state: "" };
}

function safeParseArray(json: string | null): unknown[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface PainSignal {
  signal?: string;
  strength?: string;
  source?: string;
}

function pickTopPainSignal(lead: Lead): { signal: string; source: string } {
  const signals = safeParseArray(lead.painSignals) as Array<PainSignal | string>;
  if (signals.length === 0) return { signal: "", source: "" };

  const normalized = signals.map((s) =>
    typeof s === "string" ? { signal: s } : s
  );
  const strongest =
    normalized.find((s) => s.strength === "strong") ||
    normalized.find((s) => s.strength === "moderate") ||
    normalized[0];

  return {
    signal: truncate(strongest.signal || "", 100),
    source: strongest.source || "",
  };
}

function formatSource(source: string): string {
  const map: Record<string, string> = {
    APOLLO_SEARCH: "Apollo",
    APOLLO_TRIGGER: "Apollo",
    MANUAL_IMPORT: "Manual import",
    CLOSE_IMPORT: "Close CRM",
  };
  return map[source] || source;
}

function priorityFromScore(icpScore: number | null): string {
  if (icpScore == null) return "C";
  if (icpScore >= 80) return "A";
  if (icpScore >= 65) return "B";
  return "C";
}

/** Manual A/B/C tier set on the lead wins; otherwise derive from ICP score. */
export function outreachPriority(lead: Lead): string {
  if (lead.tier === "A" || lead.tier === "B" || lead.tier === "C") {
    return lead.tier;
  }
  return priorityFromScore(lead.icpScore);
}

function websiteUrl(domain: string | null): string {
  if (!domain) return "";
  return /^https?:\/\//i.test(domain) ? domain : `https://${domain}`;
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…`;
}

function buildProspectNotes(lead: Lead): string {
  // Manual notes take priority — they're written for the call sheet.
  if (lead.notes?.trim()) return truncate(lead.notes, 500);

  const parts: string[] = [];
  if (lead.icpScore != null) parts.push(`ICP ${Math.round(lead.icpScore)}`);
  const angle = lead.recommendedAngle || lead.icpScoreReasoning;
  if (angle) parts.push(truncate(angle, 220));
  return parts.join(" — ");
}

function ownerContact(lead: Lead): string {
  const name = [lead.firstName, lead.lastName]
    .map((p) => (p || "").trim())
    .filter(Boolean)
    .join(" ");
  if (!name || name.toLowerCase() === lead.companyName.trim().toLowerCase()) {
    return "";
  }
  return name;
}

// ============================================================
// Row building + push
// ============================================================

/**
 * Named prospect fields shared by the Google Sheet row and the in-app
 * Outreach (Prospect) table, so a push lands identically in both.
 */
export function buildProspectData(lead: Lead) {
  const { city, state } = parseCityState(lead.companyLocation);
  const pain = pickTopPainSignal(lead);

  return {
    status: "New",
    businessName: lead.companyName,
    ownerContact: ownerContact(lead) || null,
    phone: lead.phone || null,
    email: lead.email || null,
    websiteUrl: websiteUrl(lead.companyDomain) || null,
    city: city || null,
    state: state || null,
    vertical: lead.industry || null,
    painSignal: pain.signal || null,
    signalSource: pain.source || formatSource(lead.source) || null,
    priority: outreachPriority(lead),
    prospectNotes: buildProspectNotes(lead) || null,
    touchCount: 0,
  };
}

export function buildOutreachRow(lead: Lead): (string | number)[] {
  const p = buildProspectData(lead);

  return [
    p.status, // Status
    p.businessName, // Business Name
    p.ownerContact || "", // Owner/Contact
    p.phone || "", // Phone
    p.email || "", // Email
    p.websiteUrl || "", // Website URL
    p.city || "", // City
    p.state || "", // State
    p.vertical || "", // Vertical
    p.painSignal || "", // Pain Signal
    p.signalSource || "", // Signal Source
    p.priority, // Priority
    p.prospectNotes || "", // Prospect Notes
    p.touchCount, // Touch #
    "", // First Touch
    "", // Last Touch
    "", // Channel
    "", // Outcome
    "", // Objection
    "", // Stage
    "", // Next Step
    "", // Next Step Date
    "", // Activity Notes
  ];
}

export interface OutreachPushResult {
  success: boolean;
  error?: string;
}

export async function pushLeadToOutreachSheet(
  lead: Lead,
  config: OutreachSheetConfig
): Promise<OutreachPushResult> {
  const row = buildOutreachRow(lead);

  let response: Response;
  try {
    // Apps Script web apps answer via a 302 redirect — fetch follows it.
    response = await fetch(config.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: config.secret || undefined,
        tab: PROSPECTS_TAB,
        row,
      }),
    });
  } catch (error) {
    return {
      success: false,
      error: `Could not reach the outreach sheet webhook: ${
        error instanceof Error ? error.message : "network error"
      }`,
    };
  }

  const text = await response.text();
  if (!response.ok) {
    return {
      success: false,
      error: `Outreach sheet webhook returned ${response.status}: ${truncate(text, 200)}`,
    };
  }

  // The Apps Script replies with JSON; an HTML body usually means a
  // deployment/permission problem rather than a successful append.
  try {
    const parsed = JSON.parse(text);
    if (parsed && parsed.ok === false) {
      return {
        success: false,
        error: `Outreach sheet rejected the row: ${parsed.error || "unknown error"}`,
      };
    }
  } catch {
    return {
      success: false,
      error:
        "Outreach sheet webhook did not return JSON — check the Apps Script deployment (access must be set to \"Anyone\").",
    };
  }

  return { success: true };
}
