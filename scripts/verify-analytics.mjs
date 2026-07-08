// Verify the web-analytics pipeline end-to-end: tracker endpoint -> Supabase.
//
// Sends synthetic events to <target>/api/e with a real-browser UA (the endpoint
// drops script UAs as bots), then asserts via the Supabase REST API that:
//   - pageview / click / checkout_click landed in `events`
//   - heartbeat did NOT create an `events` row
//   - a `presence` row exists with a fresh `last_seen`
// Cleans up its test rows afterwards. Exits non-zero if any check fails.
//
// Usage:
//   node scripts/verify-analytics.mjs                     # against production
//   node scripts/verify-analytics.mjs http://localhost:3000

import { readFileSync } from "node:fs";

const TARGET = (process.argv[2] || "https://admin.elenos.ai").replace(/\/$/, "");
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

// ---- Env: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from .env.local / .env ----
function loadEnv() {
  const env = { ...process.env };
  for (const file of [".env.local", ".env"]) {
    try {
      for (const line of readFileSync(file, "utf8").split("\n")) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
        if (m && !(m[1] in env)) env[m[1]] = m[2];
      }
    } catch {
      // file missing — fine
    }
  }
  return env;
}

const env = loadEnv();
const SUPABASE_URL = env.SUPABASE_URL;
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("FAIL  SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not found in env or .env.local");
  process.exit(1);
}

const sid = `verify-${Math.random().toString(36).slice(2, 10)}`;
const TEST_PATH = "/__verify";
let failures = 0;

function report(ok, name, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

async function sendEvent(type, meta = null) {
  const res = await fetch(`${TARGET}/api/e`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": BROWSER_UA },
    body: JSON.stringify({
      type,
      path: TEST_PATH,
      referrer: null,
      session_id: sid,
      meta: { ...(meta || {}), test: true, vid: sid },
    }),
  });
  return res.status;
}

async function supa(pathAndQuery, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (init.method === "DELETE") return null;
  return res.json();
}

console.log(`Target: ${TARGET}/api/e   session: ${sid}\n`);

// ---- 1. Send synthetic events ----
for (const type of ["pageview", "heartbeat", "click", "checkout_click"]) {
  const status = await sendEvent(type, type === "click" ? { name: "verify-button" } : null);
  report(status === 204, `POST ${type} accepted`, `HTTP ${status}`);
}

// Give the writes a moment to land.
await new Promise((r) => setTimeout(r, 1500));

// ---- 2. Assert what landed in Supabase ----
const events = await supa(`events?session_id=eq.${sid}&select=type`);
const types = new Set((events || []).map((e) => e.type));
report(types.has("pageview"), "events row: pageview stored");
report(types.has("click"), "events row: click stored");
report(types.has("checkout_click"), "events row: checkout_click stored");
report(!types.has("heartbeat"), "heartbeat NOT stored in events (presence-only)");

const presence = await supa(`presence?session_id=eq.${sid}&select=session_id,last_seen,vid`);
const row = (presence || [])[0];
const fresh = row && Date.now() - new Date(row.last_seen).getTime() < 60_000;
report(!!row, "presence row upserted for session");
report(!!fresh, "presence last_seen is fresh (<60s)", row ? row.last_seen : "no row");
report(row?.vid === sid, "presence row carries visitor id (meta.vid)");

// ---- 3. Clean up test rows ----
await supa(`events?session_id=eq.${sid}`, { method: "DELETE" });
await supa(`presence?session_id=eq.${sid}`, { method: "DELETE" });
console.log("\nCleaned up test rows.");

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
