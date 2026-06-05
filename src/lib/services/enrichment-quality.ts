import type { MultiSourceEnrichment } from "./enrichment-provider";

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /\bi apologize\b/i,
  /\bdon'?t see any actual research data\b/i,
  /\bwithout access to\b/i,
  /\bunable to provide\b/i,
  /\bno competitive intelligence available\b/i,
  /\bcannot recommend\b/i,
  /\binsufficient (research )?data\b/i,
  /\bnot enough information\b/i,
  /\bno relevant data\b/i,
];

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function sanitizeEnrichmentText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = normalizeWhitespace(value);
  if (!normalized) return null;
  const lowered = normalized.toLowerCase();

  if (
    lowered === "n/a" ||
    lowered === "na" ||
    lowered === "not available" ||
    lowered === "none" ||
    lowered === "unknown" ||
    lowered === "no data"
  ) {
    return null;
  }

  if (PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return null;
  }

  return normalized;
}

function sanitizePrimitive(value: unknown): string | null {
  if (typeof value === "string") return sanitizeEnrichmentText(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function hasMeaningfulObjectContent(value: Record<string, unknown>): boolean {
  return Object.values(value).some((fieldValue) => {
    if (Array.isArray(fieldValue)) return fieldValue.length > 0;
    if (fieldValue && typeof fieldValue === "object") {
      return hasMeaningfulObjectContent(fieldValue as Record<string, unknown>);
    }
    return sanitizePrimitive(fieldValue) !== null;
  });
}

export function sanitizeStructuredArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];

  return value.filter((item) => {
    if (item == null) return false;
    if (typeof item === "string") return sanitizeEnrichmentText(item) !== null;
    if (typeof item === "number" || typeof item === "boolean") return true;
    if (Array.isArray(item)) return item.length > 0;
    if (typeof item === "object") {
      return hasMeaningfulObjectContent(item as Record<string, unknown>);
    }
    return false;
  });
}

export function hasAnySourceData(data: MultiSourceEnrichment): boolean {
  return (
    data.searchResults.length > 0 ||
    data.websiteData.pages.length > 0 ||
    !!data.websiteData.careerPage ||
    data.socialData.posts.length > 0 ||
    data.apifyData.items.length > 0
  );
}

export function hasMeaningfulEnrichmentContent(
  enrichment: Record<string, unknown>
): boolean {
  const narrative = [
    sanitizeEnrichmentText(enrichment.companyBrief),
    sanitizeEnrichmentText(enrichment.contactBrief),
    sanitizeEnrichmentText(enrichment.competitiveIntel),
    sanitizeEnrichmentText(enrichment.recommendedAngle),
  ].filter(Boolean);

  const structuredSignals = [
    sanitizeStructuredArray(enrichment.triggerEvents),
    sanitizeStructuredArray(enrichment.techStack),
    sanitizeStructuredArray(enrichment.recentNews),
    sanitizeStructuredArray(enrichment.jobPostings),
    sanitizeStructuredArray(enrichment.socialHighlights),
  ].filter((items) => items.length > 0);

  return narrative.length > 0 || structuredSignals.length > 0;
}
