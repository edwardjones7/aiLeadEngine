import "server-only";
import { getSupabase } from "@/lib/supabase";

export type Range = "7d" | "30d" | "all";

export interface AnalyticsSummary {
  range: Range;
  windowStart: string | null;
  configured: boolean;
  error: string | null;
  totals: {
    sessions: number;
    pageviews: number;
    ctaClicks: number;
    calendlyClicks: number;
    formSubmits: number;
  };
  topPages: { path: string; count: number }[];
  topReferrers: { referrer: string; count: number }[];
  topCountries: { country: string; count: number }[];
  daily: { date: string; pageviews: number; sessions: number }[];
  funnel: {
    pageviews: number;
    ctaClicks: number;
    calendlyClicks: number;
    formSubmits: number;
  };
  recent: {
    id: number;
    occurred_at: string;
    type: string;
    path: string;
    referrer: string | null;
    country: string | null;
  }[];
}

interface EventRow {
  id: number;
  occurred_at: string;
  type: string;
  path: string;
  referrer: string | null;
  session_id: string;
  country: string | null;
}

function rangeStart(range: Range): Date | null {
  if (range === "all") return null;
  const days = range === "7d" ? 7 : 30;
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

function referrerHost(referrer: string | null): string {
  if (!referrer) return "direct";
  try {
    const u = new URL(referrer);
    return u.hostname || "direct";
  } catch {
    return "direct";
  }
}

function emptySummary(range: Range, windowStart: string | null, error: string | null): AnalyticsSummary {
  return {
    range,
    windowStart,
    configured: error === null,
    error,
    totals: { sessions: 0, pageviews: 0, ctaClicks: 0, calendlyClicks: 0, formSubmits: 0 },
    topPages: [],
    topReferrers: [],
    topCountries: [],
    daily: [],
    funnel: { pageviews: 0, ctaClicks: 0, calendlyClicks: 0, formSubmits: 0 },
    recent: [],
  };
}

export async function getAnalytics(range: Range): Promise<AnalyticsSummary> {
  const start = rangeStart(range);
  const startIso = start ? start.toISOString() : null;

  let events: EventRow[];
  try {
    const sb = getSupabase();
    let q = sb.from("events").select("id, occurred_at, type, path, referrer, session_id, country");
    if (startIso) q = q.gte("occurred_at", startIso);
    const { data, error } = await q.order("occurred_at", { ascending: false }).limit(50000);
    if (error) return emptySummary(range, startIso, error.message);
    events = (data ?? []) as EventRow[];
  } catch (e) {
    return emptySummary(range, startIso, e instanceof Error ? e.message : "Supabase not configured");
  }

  const sessionSet = new Set<string>();
  let pageviews = 0;
  let ctaClicks = 0;
  let calendlyClicks = 0;
  let formSubmits = 0;

  const pagesByPath = new Map<string, number>();
  const refsByHost = new Map<string, number>();
  const byCountry = new Map<string, number>();
  // date -> { pageviews, sessions:Set }
  const byDay = new Map<string, { pageviews: number; sessions: Set<string> }>();

  for (const e of events) {
    sessionSet.add(e.session_id);

    const day = e.occurred_at.slice(0, 10); // YYYY-MM-DD
    const bucket = byDay.get(day) ?? { pageviews: 0, sessions: new Set<string>() };
    bucket.sessions.add(e.session_id);

    if (e.type === "pageview") {
      pageviews += 1;
      bucket.pageviews += 1;
      pagesByPath.set(e.path, (pagesByPath.get(e.path) || 0) + 1);
    } else if (e.type === "cta_click") {
      ctaClicks += 1;
    } else if (e.type === "calendly_click") {
      calendlyClicks += 1;
    } else if (e.type === "form_submit") {
      formSubmits += 1;
    }
    byDay.set(day, bucket);

    const refKey = referrerHost(e.referrer);
    refsByHost.set(refKey, (refsByHost.get(refKey) || 0) + 1);

    const country = e.country || "Unknown";
    byCountry.set(country, (byCountry.get(country) || 0) + 1);
  }

  const topPages = Array.from(pagesByPath.entries())
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const topReferrers = Array.from(refsByHost.entries())
    .map(([referrer, count]) => ({ referrer, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const topCountries = Array.from(byCountry.entries())
    .map(([country, count]) => ({ country, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const daily = Array.from(byDay.entries())
    .map(([date, v]) => ({ date, pageviews: v.pageviews, sessions: v.sessions.size }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const recent = events.slice(0, 25).map((e) => ({
    id: e.id,
    occurred_at: e.occurred_at,
    type: e.type,
    path: e.path,
    referrer: e.referrer,
    country: e.country,
  }));

  return {
    range,
    windowStart: startIso,
    configured: true,
    error: null,
    totals: { sessions: sessionSet.size, pageviews, ctaClicks, calendlyClicks, formSubmits },
    topPages,
    topReferrers,
    topCountries,
    daily,
    funnel: { pageviews, ctaClicks, calendlyClicks, formSubmits },
    recent,
  };
}
