import { NextResponse } from "next/server";
import {
  ingestCloseMessageEvent,
  isCloseWebhookAuthorized,
  resolveCloseWebhookSecret,
} from "@/lib/services/close-tracking";

export async function GET() {
  const secret = await resolveCloseWebhookSecret();

  return NextResponse.json({
    ok: true,
    provider: "close",
    configured: !!secret,
    message: secret
      ? "Close webhook receiver is configured."
      : "Close webhook secret is not configured. Set CLOSE_WEBHOOK_SECRET or closeWebhookSecret setting.",
  });
}

export async function POST(request: Request) {
  try {
    const secret = await resolveCloseWebhookSecret();
    if (!secret) {
      return NextResponse.json(
        {
          error:
            "Close webhook secret is not configured. Set CLOSE_WEBHOOK_SECRET or closeWebhookSecret setting.",
        },
        { status: 503 }
      );
    }

    const authorized = await isCloseWebhookAuthorized(request);
    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized webhook request" }, { status: 401 });
    }

    const payload = await request.json().catch(() => null);
    if (!payload) {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const events = Array.isArray(payload) ? payload : [payload];
    const results = [];

    for (const event of events) {
      try {
        const result = await ingestCloseMessageEvent(event);
        results.push(result);
      } catch (error) {
        results.push({
          status: "ignored" as const,
          message:
            error instanceof Error
              ? error.message
              : "Unexpected webhook ingestion error",
        });
      }
    }

    return NextResponse.json({
      success: true,
      received: events.length,
      tracked: results.filter((item) => item.status === "tracked").length,
      duplicates: results.filter((item) => item.status === "duplicate").length,
      notFound: results.filter((item) => item.status === "not_found").length,
      ignored: results.filter((item) => item.status === "ignored").length,
      results,
    });
  } catch (error) {
    console.error("Close webhook ingestion failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
