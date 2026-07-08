import { NextResponse, type NextRequest } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { clientIp, hashIp, clientCountry } from "@/lib/track-headers";
import { preflight, withCors } from "@/lib/cors";

export const runtime = "nodejs";

// pageview/cta/calendly/form land in `events`. `click` is element-level
// ([data-track]). `checkout_click`/`course_plug_click` come from the /course
// and /learn funnels. `heartbeat` is presence-only (powers "live now") and is
// NOT written to `events` to avoid bloat.
const ALLOWED_TYPES = new Set([
  "pageview",
  "cta_click",
  "calendly_click",
  "form_submit",
  "click",
  "checkout_click",
  "course_plug_click",
  "heartbeat",
]);

// Drop automated traffic server-side so it never inflates the numbers. A
// missing UA is almost always a script/bot (real browsers always send one).
function isBotUserAgent(ua: string | null): boolean {
  if (!ua) return true;
  return /bot|crawl|spider|slurp|headless|phantom|puppeteer|playwright|lighthouse|gtmetrix|pingdom|prerender|curl|wget|python-requests|axios|go-http|node-fetch/i.test(
    ua
  );
}

export function OPTIONS(req: NextRequest) {
  return preflight(req);
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return withCors(req, new NextResponse(null, { status: 400 }));
  }

  const type = String(body.type || "");
  const path = String(body.path || "");
  const sessionId = String(body.session_id || "");
  if (!ALLOWED_TYPES.has(type) || !path || !sessionId) {
    return withCors(req, new NextResponse(null, { status: 400 }));
  }

  // Silently accept-and-drop bots (204 so the client doesn't retry or log).
  if (isBotUserAgent(req.headers.get("user-agent"))) {
    return withCors(req, new NextResponse(null, { status: 204 }));
  }

  const referrer = body.referrer ? String(body.referrer).slice(0, 500) : null;
  const meta =
    body.meta && typeof body.meta === "object" && !Array.isArray(body.meta)
      ? (body.meta as Record<string, unknown>)
      : null;

  const sid = sessionId.slice(0, 64);
  const normalizedPath = path.slice(0, 300);
  const country = clientCountry(req);
  const vid = meta && typeof meta.vid === "string" ? meta.vid.slice(0, 64) : null;

  const sb = getSupabase();

  // Refresh live presence on any active signal (pageview or heartbeat).
  if (type === "heartbeat" || type === "pageview") {
    try {
      const { error } = await sb
        .from("presence")
        .upsert(
          { session_id: sid, last_seen: new Date().toISOString(), path: normalizedPath, country, vid },
          { onConflict: "session_id" }
        );
      if (error) console.error("[api/e] presence upsert failed:", error.message);
    } catch (e) {
      // best-effort — never fail the caller, but leave a trace in the logs
      console.error("[api/e] presence upsert threw:", e instanceof Error ? e.message : e);
    }
  }

  // Heartbeats are presence-only — everything else is a real event.
  if (type !== "heartbeat") {
    try {
      const { error } = await sb.from("events").insert({
        type,
        path: normalizedPath,
        referrer,
        session_id: sid,
        ip_hash: hashIp(clientIp(req)),
        country,
        meta,
      });
      if (error) console.error("[api/e] events insert failed:", error.message);
    } catch (e) {
      // Analytics is best-effort — never fail the caller / leak an error.
      console.error("[api/e] events insert threw:", e instanceof Error ? e.message : e);
    }
  }

  return withCors(req, new NextResponse(null, { status: 204 }));
}
