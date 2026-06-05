import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import {
  ApifyApiError,
  getApifyCatalogPreview,
  getApifyDatasetItems,
  getApifyRun,
  resolveApifyApiToken,
  runApifyAgent,
} from "@/lib/services/apify";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("list-catalog"),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  z.object({
    action: z.literal("run-agent"),
    agentType: z.enum(["ACTOR", "TASK"]),
    agentId: z.string().min(1),
    input: z.record(z.string(), z.unknown()).optional(),
    build: z.string().optional(),
    memoryMbytes: z.number().int().min(128).max(32768).optional(),
    timeoutSecs: z.number().int().min(5).max(3600).optional(),
    waitForFinishSecs: z.number().int().min(0).max(300).optional(),
    fetchDatasetItems: z.boolean().optional(),
    datasetItemsLimit: z.number().int().min(1).max(5000).optional(),
    cleanDatasetItems: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("get-run"),
    runId: z.string().min(1),
    waitForFinishSecs: z.number().int().min(0).max(300).optional(),
  }),
  z.object({
    action: z.literal("get-dataset-items"),
    datasetId: z.string().min(1),
    limit: z.number().int().min(1).max(5000).optional(),
    offset: z.number().int().min(0).optional(),
    clean: z.boolean().optional(),
    fields: z.array(z.string()).optional(),
  }),
]);

async function requireAdmin() {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return null;
  }
  return session;
}

export async function GET() {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const tokenResult = await resolveApifyApiToken();
    if (!tokenResult.apiToken) {
      return NextResponse.json({
        configured: false,
        error: tokenResult.error,
      });
    }

    const preview = await getApifyCatalogPreview({ limit: 10 });
    return NextResponse.json({
      configured: true,
      source: tokenResult.source,
      actorCount: preview.actors.length,
      taskCount: preview.tasks.length,
      datasetCount: preview.datasets.length,
      preview,
    });
  } catch (error) {
    console.error("Apify admin GET error:", error);
    const status = error instanceof ApifyApiError ? error.statusCode : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    switch (parsed.data.action) {
      case "list-catalog": {
        const preview = await getApifyCatalogPreview({
          limit: parsed.data.limit ?? 20,
        });
        return NextResponse.json({
          message: "Apify catalog fetched",
          ...preview,
        });
      }

      case "run-agent": {
        const result = await runApifyAgent({
          agentType: parsed.data.agentType,
          agentId: parsed.data.agentId,
          input: parsed.data.input,
          build: parsed.data.build,
          memoryMbytes: parsed.data.memoryMbytes,
          timeoutSecs: parsed.data.timeoutSecs,
          waitForFinishSecs: parsed.data.waitForFinishSecs,
          fetchDatasetItems: parsed.data.fetchDatasetItems ?? false,
          datasetItemsLimit: parsed.data.datasetItemsLimit,
          cleanDatasetItems: parsed.data.cleanDatasetItems,
        });

        return NextResponse.json({
          message: `Apify ${parsed.data.agentType.toLowerCase()} run started`,
          run: result.run,
          datasetItems: result.datasetItems,
          datasetItemCount: result.datasetItems.length,
        });
      }

      case "get-run": {
        const run = await getApifyRun(parsed.data.runId, {
          waitForFinishSecs: parsed.data.waitForFinishSecs,
        });
        return NextResponse.json({ run });
      }

      case "get-dataset-items": {
        const items = await getApifyDatasetItems(parsed.data.datasetId, {
          limit: parsed.data.limit,
          offset: parsed.data.offset,
          clean: parsed.data.clean,
          fields: parsed.data.fields,
        });
        return NextResponse.json({
          datasetId: parsed.data.datasetId,
          count: items.length,
          items,
        });
      }
    }
  } catch (error) {
    console.error("Apify admin POST error:", error);
    const status = error instanceof ApifyApiError ? error.statusCode : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status }
    );
  }
}
