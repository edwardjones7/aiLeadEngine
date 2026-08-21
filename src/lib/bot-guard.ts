import "server-only";
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { withCors } from "@/lib/cors";
import { clientIp } from "@/lib/track-headers";

/**
 * Shared bot defence for the public elenos.ai forms (contact, newsletter,
 * lead magnet, booking).
 *
 * Context: these endpoints were being used for list bombing — a script POSTs
 * JSON straight at the API with a harvested victim address, and we dutifully
 * email that stranger a "welcome" / "thanks for reaching out". The browser-side
 * honeypot and time-trap never see such a request, so they can't stop it. Only
 * the checks below run server-side on every request, whatever sent it.
 *
 * Layers, cheapest first:
 *   1. Honeypot     — hidden `_gotcha` field; only bots fill it.
 *   2. Time-trap    — `form_ms` from first field interaction to submit.
 *   3. Origin gate  — Origin/Referer must be one of ours. Kills naive direct
 *                     POSTs outright (CORS headers alone never do: they only
 *                     constrain browsers, not curl).
 *   4. Rate limit   — per-IP sliding window, per endpoint.
 *   5. Turnstile    — Cloudflare's challenge token. The only layer a headless
 *                     browser can't trivially satisfy, so it's the backstop.
 *
 * Rejections are silent by design: callers return a fake `{ ok: true }` so a
 * bot can't tell which layer caught it and tune around it.
 */

export type GuardVerdict =
  | { ok: true }
  | { ok: false; reason: "honeypot" | "time_trap" | "origin" | "rate_limit" | "turnstile" };

/**
 * A trusted server-to-server caller, identified by a shared secret header.
 *
 * Every layer above assumes a browser on our own site. The AI receptionist
 * books over the phone from a Node process: no Origin, no Referer, and no way
 * to mint a Turnstile token. It was therefore failing the origin gate and
 * getting the deliberately-fake `{ ok: true }` back — so callers were told
 * "you're booked" while nothing was written. This is the supported way for our
 * own server to book: it proves identity with a secret instead of with a
 * browser.
 *
 * Unset `BOOKING_API_KEY` means "no trusted clients", never "trust everyone" —
 * the opposite of turnstileOk's fail-open, and deliberately so: this bypasses
 * every bot defence, so a missing key must fail CLOSED.
 */
export function isTrustedServerClient(req: NextRequest): boolean {
  const expected = process.env.BOOKING_API_KEY;
  if (!expected) return false;
  const provided = req.headers.get("x-booking-key");
  if (!provided) return false;

  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  // timingSafeEqual throws on a length mismatch, so check it first. The length
  // is not the secret; the bytes are.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Minimum plausible ms between a human touching the form and submitting. */
const MIN_FORM_MS = 800;

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function allowedOrigins(): string[] {
  const raw = process.env.PUBLIC_ALLOWED_ORIGINS || process.env.NEXT_PUBLIC_SITE_ORIGIN || "";
  return raw
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

/**
 * The request must carry an Origin (or, for older clients, a Referer) that we
 * recognise. When no allowlist is configured we can't enforce anything, so we
 * let it through rather than breaking every form on a misconfigured deploy.
 */
function originAllowed(req: NextRequest): boolean {
  const allow = allowedOrigins();
  if (allow.length === 0) return true;

  const origin = req.headers.get("origin")?.replace(/\/$/, "");
  if (origin) return allow.includes(origin);

  const referer = req.headers.get("referer");
  if (referer) {
    try {
      return allow.includes(new URL(referer).origin);
    } catch {
      return false;
    }
  }

  // No Origin and no Referer is not a browser submitting our form.
  return false;
}

/**
 * Per-IP sliding window, held in module scope.
 *
 * This is per-lambda-instance, so it is a speed bump rather than a guarantee —
 * a distributed attack spread across IPs and instances slips past it. That's
 * fine: it exists to blunt bursts from a single source, and Turnstile is the
 * layer doing the real work. Kept in memory deliberately so there's no table to
 * migrate and no extra round-trip on the happy path.
 */
const hits = new Map<string, number[]>();
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_MAX = 5;

function rateLimited(req: NextRequest, bucket: string): boolean {
  const ip = clientIp(req);
  if (!ip) return false;

  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);

  if (recent.length >= RATE_MAX) {
    hits.set(key, recent);
    return true;
  }

  recent.push(now);
  hits.set(key, recent);

  // Opportunistic sweep so a long-lived instance doesn't grow unbounded.
  if (hits.size > 5000) {
    const stale: string[] = [];
    hits.forEach((times, k) => {
      if (times.every((t) => now - t >= RATE_WINDOW_MS)) stale.push(k);
    });
    for (const k of stale) hits.delete(k);
  }

  return false;
}

/**
 * Verify a Cloudflare Turnstile token.
 *
 * Fails OPEN when `TURNSTILE_SECRET_KEY` is unset — that's what lets this ship
 * before the keys exist and keeps local dev working. Once the secret is set it
 * fails CLOSED: a missing or invalid token is a rejection.
 */
async function turnstileOk(req: NextRequest, token: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;

  try {
    const form = new URLSearchParams({ secret, response: token });
    const ip = clientIp(req);
    if (ip) form.set("remoteip", ip);

    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;

    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    // Cloudflare unreachable or slow. Reject: an endpoint that opens up
    // whenever the verifier hiccups is an endpoint bots will make hiccup.
    return false;
  }
}

export type GuardOptions = {
  /** Rate-limit bucket; use the endpoint name so limits don't bleed across forms. */
  bucket: string;
  /**
   * Require a plausible `form_ms`. Our own clients always send it, so the
   * public list-bombing targets (contact, subscribe, lead) set this true and
   * treat "missing" as a rejection. Booking leaves it false because a slot can
   * legitimately be picked long before the details form is touched.
   */
  requireFormMs?: boolean;
};

/**
 * Run every layer against an already-parsed JSON body.
 * Callers should treat any `ok: false` as "pretend it worked, write nothing".
 */
export async function guardPublicForm(
  req: NextRequest,
  body: Record<string, unknown>,
  opts: GuardOptions,
): Promise<GuardVerdict> {
  if (String(body._gotcha || "").trim()) {
    return { ok: false, reason: "honeypot" };
  }

  const formMs = Number(body.form_ms);
  if (opts.requireFormMs) {
    if (!Number.isFinite(formMs) || formMs < MIN_FORM_MS) {
      return { ok: false, reason: "time_trap" };
    }
  } else if (Number.isFinite(formMs) && formMs >= 0 && formMs < MIN_FORM_MS) {
    return { ok: false, reason: "time_trap" };
  }

  if (!originAllowed(req)) {
    return { ok: false, reason: "origin" };
  }

  if (rateLimited(req, opts.bucket)) {
    return { ok: false, reason: "rate_limit" };
  }

  const token = String(body.turnstile_token || body["cf-turnstile-response"] || "").trim();
  if (!(await turnstileOk(req, token))) {
    return { ok: false, reason: "turnstile" };
  }

  return { ok: true };
}

/**
 * The response to send for a failed verdict.
 *
 * Most layers get a fake `{ ok: true }`: a bot that can't tell it was filtered
 * has nothing to tune against, and anything reaching those layers is not a
 * person. Turnstile is the deliberate exception — knowing you failed a
 * challenge doesn't help you pass one, and a real visitor on a flaky network
 * needs to be told to retry rather than shown a success that silently dropped
 * their message.
 */
export function guardFailureResponse(req: NextRequest, verdict: { reason: string }): NextResponse {
  // Silent to the CALLER, never silent to us. The fake ok:true is what kept a
  // real integration failing unnoticed for weeks: our own receptionist was
  // being rejected at the origin gate and reporting success to callers, and
  // nothing anywhere said so. Logging the reason server-side costs a bot
  // nothing — it can't read our logs — and makes the next one obvious.
  console.warn(
    `[bot-guard] rejected ${req.method} ${new URL(req.url).pathname}: ${verdict.reason} ` +
      `(origin=${req.headers.get("origin") ?? "none"}, referer=${req.headers.get("referer") ? "present" : "none"}) ` +
      `→ responding ${verdict.reason === "turnstile" ? "403" : "fake ok:true"}`,
  );
  if (verdict.reason === "turnstile") {
    return withCors(
      req,
      NextResponse.json({ ok: false, error: "verification_failed" }, { status: 403 }),
    );
  }
  return withCors(req, NextResponse.json({ ok: true }));
}

/**
 * Gmail ignores dots and +tags in the local part; list-bombing bots exploit
 * that to re-add one inbox many times past a unique constraint. Store the
 * canonical form — delivery is unaffected.
 */
export function canonicalEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  if (domain === "gmail.com" || domain === "googlemail.com") {
    return `${local.split("+")[0].replace(/\./g, "")}@gmail.com`;
  }
  return email;
}
