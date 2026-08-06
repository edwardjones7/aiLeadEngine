import { NextResponse, type NextRequest } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { clientIp, hashIp } from "@/lib/track-headers";
import { preflight, withCors } from "@/lib/cors";
import { notifyDiscord } from "@/lib/discord";
import { sendSubscribeWelcomeEmail } from "@/lib/email";
import { unsubscribeUrl } from "@/lib/unsubscribe";
import { guardPublicForm, guardFailureResponse, canonicalEmail } from "@/lib/bot-guard";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function OPTIONS(req: NextRequest) {
  return preflight(req);
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return withCors(req, NextResponse.json({ ok: false, error: "bad_body" }, { status: 400 }));
  }

  // This endpoint is the prime list-bombing target: one POST makes us mail a
  // stranger. Guard before anything is stored or sent.
  const guard = await guardPublicForm(req, body, { bucket: "subscribe", requireFormMs: true });
  if (!guard.ok) {
    return guardFailureResponse(req, guard);
  }

  const email = canonicalEmail(String(body.email || "").trim().toLowerCase());
  const sourcePath = body.source_path ? String(body.source_path).trim().slice(0, 300) : null;

  if (!EMAIL_RE.test(email) || email.length > 200) {
    return withCors(req, NextResponse.json({ ok: false, error: "invalid_email" }, { status: 400 }));
  }

  const { data, error } = await getSupabase()
    .from("subscribers")
    .upsert(
      {
        email,
        source_path: sourcePath,
        ip_hash: hashIp(clientIp(req)),
        status: "active",
      },
      { onConflict: "email", ignoreDuplicates: true },
    )
    .select("email");

  if (error) {
    return withCors(req, NextResponse.json({ ok: false, error: "db" }, { status: 500 }));
  }

  // Only first-time subscribers get the welcome + Discord ping (ignoreDuplicates
  // returns an empty array for repeats).
  if (data && data.length > 0) {
    await sendSubscribeWelcomeEmail({
      email,
      unsubscribeUrl: unsubscribeUrl(req.nextUrl.origin, email),
    });
    await notifyDiscord("subscribers", {
      title: "New newsletter subscriber",
      fields: [
        { name: "Email", value: email, inline: true },
        { name: "Source", value: sourcePath ?? "", inline: true },
      ],
    });
  }

  return withCors(req, NextResponse.json({ ok: true }));
}
