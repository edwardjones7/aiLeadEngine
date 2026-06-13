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
    clicks: number;
  };
  topPages: { path: string; count: number }[];
  topReferrers: { referrer: string; count: number }[];
  topCountries: { country: string; count: number }[];
  topClicks: { name: string; count: number }[];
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

export interface LiveVisitors {
  count: number;
  configured: boolean;
  error: string | null;
  recent: { path: string | null; country: string | null }[];
}

interface EventRow {
  id: number;
  occurred_at: string;
  type: string;
  path: string;
  referrer: string | null;
  session_id: string;
  country: string | null;
  meta: Record<string, unknown> | null;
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
    totals: { sessions: 0, pageviews: 0, ctaClicks: 0, calendlyClicks: 0, formSubmits: 0, clicks: 0 },
    topPages: [],
    topReferrers: [],
    topCountries: [],
    topClicks: [],
    daily: [],
    funnel: { pageviews: 0, ctaClicks: 0, calendlyClicks: 0, formSubmits: 0 },
    recent: [],
  };
}

// ============================================================
// Live visitors — "who's live on the site right now"
// Reads the `presence` table (one upserted row per active session). Live =
// rows whose last_seen is within `windowSecs`. Exact count via PostgREST.
// ============================================================
export async function getLiveVisitors(windowSecs = 30): Promise<LiveVisitors> {
  const sinceIso = new Date(Date.now() - windowSecs * 1000).toISOString();
  try {
    const sb = getSupabase();
    const { data, error, count } = await sb
      .from("presence")
      .select("path, country", { count: "exact" })
      .gte("last_seen", sinceIso)
      .order("last_seen", { ascending: false })
      .limit(50);
    if (error) return { count: 0, configured: true, error: error.message, recent: [] };
    const rows = (data ?? []) as { path: string | null; country: string | null }[];
    return {
      count: count ?? rows.length,
      configured: true,
      error: null,
      recent: rows,
    };
  } catch (e) {
    return {
      count: 0,
      configured: false,
      error: e instanceof Error ? e.message : "Supabase not configured",
      recent: [],
    };
  }
}

// ============================================================
// Dashboard summary
// Primary path: the `analytics_summary(p_since)` Postgres RPC aggregates in the
// database (correct at any volume). Fallback: in-memory aggregation over the
// most recent rows, used only if the RPC isn't installed yet.
// ============================================================
export async function getAnalytics(range: Range): Promise<AnalyticsSummary> {
  const start = rangeStart(range);
  const startIso = start ? start.toISOString() : null;

  let sb: ReturnType<typeof getSupabase>;
  try {
    sb = getSupabase();
  } catch (e) {
    return emptySummary(range, startIso, e instanceof Error ? e.message : "Supabase not configured");
  }

  // ---- Primary: server-side aggregation via RPC ----
  try {
    const { data, error } = await sb.rpc("analytics_summary", { p_since: startIso });
    if (!error && data) {
      return shapeFromRpc(range, startIso, data as RpcSummary);
    }
    // If the function is missing (not yet migrated), fall through to in-memory.
  } catch {
    // fall through
  }

  // ---- Fallback: in-memory aggregation ----
  return inMemorySummary(sb, range, startIso);
}

interface RpcSummary {
  totals?: Partial<AnalyticsSummary["totals"]>;
  topPages?: { path: string; count: number }[];
  topReferrers?: { referrer: string; count: number }[];
  topCountries?: { country: string; count: number }[];
  topClicks?: { name: string; count: number }[];
  daily?: { date: string; pageviews: number; sessions: number }[];
  recent?: AnalyticsSummary["recent"];
}

function shapeFromRpc(range: Range, windowStart: string | null, d: RpcSummary): AnalyticsSummary {
  const totals = {
    sessions: d.totals?.sessions ?? 0,
    pageviews: d.totals?.pageviews ?? 0,
    ctaClicks: d.totals?.ctaClicks ?? 0,
    calendlyClicks: d.totals?.calendlyClicks ?? 0,
    formSubmits: d.totals?.formSubmits ?? 0,
    clicks: d.totals?.clicks ?? 0,
  };
  return {
    range,
    windowStart,
    configured: true,
    error: null,
    totals,
    topPages: d.topPages ?? [],
    topReferrers: d.topReferrers ?? [],
    topCountries: d.topCountries ?? [],
    topClicks: d.topClicks ?? [],
    daily: d.daily ?? [],
    funnel: {
      pageviews: totals.pageviews,
      ctaClicks: totals.ctaClicks,
      calendlyClicks: totals.calendlyClicks,
      formSubmits: totals.formSubmits,
    },
    recent: d.recent ?? [],
  };
}

async function inMemorySummary(
  sb: ReturnType<typeof getSupabase>,
  range: Range,
  startIso: string | null
): Promise<AnalyticsSummary> {
  let events: EventRow[];
  try {
    let q = sb.from("events").select("id, occurred_at, type, path, referrer, session_id, country, meta");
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
  let clicks = 0;

  const pagesByPath = new Map<string, number>();
  const refsByHost = new Map<string, number>();
  const byCountry = new Map<string, number>();
  const clicksByName = new Map<string, number>();
  // date -> { pageviews, sessions:Set }
  const byDay = new Map<string, { pageviews: number; sessions: Set<string> }>();

  for (const e of events) {
    sessionSet.add(e.session_id);

    const day = e.occurred_at.slice(0, 10); // YYYY-MM-DD (UTC ISO)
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
    } else if (e.type === "click") {
      clicks += 1;
      const name = typeof e.meta?.name === "string" ? (e.meta.name as string) : null;
      if (name) clicksByName.set(name, (clicksByName.get(name) || 0) + 1);
    }
    byDay.set(day, bucket);

    const refKey = referrerHost(e.referrer);
    refsByHost.set(refKey, (refsByHost.get(refKey) || 0) + 1);

    const country = e.country || "Unknown";
    byCountry.set(country, (byCountry.get(country) || 0) + 1);
  }

  const topN = <K extends string>(
    m: Map<string, number>,
    key: K
  ): ({ [P in K]: string } & { count: number })[] =>
    Array.from(m.entries())
      .map(([k, count]) => ({ [key]: k, count }) as { [P in K]: string } & { count: number })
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
    totals: { sessions: sessionSet.size, pageviews, ctaClicks, calendlyClicks, formSubmits, clicks },
    topPages: topN(pagesByPath, "path"),
    topReferrers: topN(refsByHost, "referrer"),
    topCountries: topN(byCountry, "country"),
    topClicks: topN(clicksByName, "name"),
    daily,
    funnel: { pageviews, ctaClicks, calendlyClicks, formSubmits },
    recent,
  };
}
