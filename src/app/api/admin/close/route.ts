import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getLeadStatuses,
  getCustomFields,
  listSmartViews,
  deleteSmartView,
  createSmartView,
  importLeadsFromClose,
  CloseApiError,
} from "@/lib/services/close";
import {
  ensureCustomFields,
  ensureSmartViews,
  getFieldMap,
  updateTagChoices,
  runCloseSetup,
} from "@/lib/services/close-setup";
import { resolveCloseApiKey } from "@/lib/services/close-key";
import { z } from "zod";

// ============================================================
// GET /api/admin/close — Close CRM integration status
// ============================================================

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user || (session.user as { role?: string }).role !== "ADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const closeKeyResult = await resolveCloseApiKey();
    const hasApiKey = !!closeKeyResult.apiKey;

    // Test connection
    let connected = false;
    let statuses: Array<{ id: string; label: string }> = [];
    if (hasApiKey) {
      try {
        statuses = await getLeadStatuses();
        connected = true;
      } catch {
        connected = false;
      }
    }

    // Get field map
    const fieldMap = await getFieldMap();

    // Get smart views
    let smartViews: Array<{ id: string; name: string; query?: unknown }> = [];
    if (connected) {
      try {
        smartViews = await listSmartViews();
      } catch { /* ignore */ }
    }

    // Get custom fields
    let customFields: Array<{ id: string; name: string; type: string }> = [];
    if (connected) {
      try {
        const allFields = await getCustomFields();
        customFields = allFields.filter((f) => f.name.startsWith("Lead Engine:"));
      } catch { /* ignore */ }
    }

    // Sync stats
    const totalSynced = await prisma.lead.count({
      where: { closeLeadId: { not: null } },
    });
    const lastSynced = await prisma.lead.findFirst({
      where: { closeSyncedAt: { not: null } },
      orderBy: { closeSyncedAt: "desc" },
      select: { closeSyncedAt: true },
    });

    // Recent CRM activities
    const recentActivities = await prisma.activity.findMany({
      where: { type: "CRM_SYNCED" },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: {
        lead: { select: { firstName: true, lastName: true, companyName: true } },
      },
    });

    // Status mapping from settings
    const statusMappingSetting = await prisma.systemSetting.findUnique({
      where: { key: "close_status_mapping" },
    });
    let statusMapping: Record<string, string> = {};
    if (statusMappingSetting) {
      try {
        statusMapping = JSON.parse(statusMappingSetting.value);
      } catch { /* ignore */ }
    }

    // Tag choices
    const tagsSetting = await prisma.systemSetting.findUnique({
      where: { key: "close_tag_choices" },
    });
    let tagChoices: string[] = [];
    if (tagsSetting) {
      try {
        tagChoices = JSON.parse(tagsSetting.value);
      } catch { /* ignore */ }
    }

    // Sync destination + default sync tags
    const syncSettings = await prisma.systemSetting.findMany({
      where: {
        key: {
          in: [
            "close_sync_target_smart_view_id",
            "close_sync_target_smart_view_name",
            "close_sync_default_tags",
          ],
        },
      },
      select: { key: true, value: true },
    });
    const syncMap = new Map(syncSettings.map((setting) => [setting.key, setting.value]));
    const syncTargetSmartViewId = syncMap.get("close_sync_target_smart_view_id") || null;
    const syncTargetSmartViewName = syncMap.get("close_sync_target_smart_view_name") || null;

    let syncDefaultTags: string[] = [];
    const syncTagRaw = syncMap.get("close_sync_default_tags");
    if (syncTagRaw) {
      try {
        const parsed = JSON.parse(syncTagRaw);
        if (Array.isArray(parsed)) {
          syncDefaultTags = parsed.map((tag) => String(tag).trim()).filter(Boolean);
        }
      } catch {
        syncDefaultTags = syncTagRaw
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean);
      }
    }

    return NextResponse.json({
      hasApiKey,
      apiKeyError: closeKeyResult.error,
      connected,
      fieldMap,
      customFields,
      smartViews,
      statuses,
      statusMapping,
      tagChoices,
      syncTargetSmartViewId,
      syncTargetSmartViewName,
      syncDefaultTags,
      syncStats: {
        totalSynced,
        lastSyncedAt: lastSynced?.closeSyncedAt || null,
      },
      recentActivities: recentActivities.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description,
        leadName: a.lead
          ? `${a.lead.firstName} ${a.lead.lastName}`
          : null,
        companyName: a.lead?.companyName || null,
        createdAt: a.createdAt,
      })),
    });
  } catch (error) {
    console.error("Error fetching Close CRM status:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}

// ============================================================
// POST /api/admin/close — Close CRM actions
// ============================================================

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("setup"),
  }),
  z.object({
    action: z.literal("setup-fields"),
  }),
  z.object({
    action: z.literal("setup-smart-views"),
  }),
  z.object({
    action: z.literal("create-smart-view"),
    name: z.string().min(1),
    query: z.string().min(1),
  }),
  z.object({
    action: z.literal("delete-smart-view"),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("update-tags"),
    tags: z.array(z.string()),
  }),
  z.object({
    action: z.literal("update-sync-config"),
    smartViewId: z.string().nullable().optional(),
    smartViewName: z.string().nullable().optional(),
    tags: z.array(z.string()),
  }),
  z.object({
    action: z.literal("sync-statuses"),
    mapping: z.record(z.string(), z.string()),
  }),
  z.object({
    action: z.literal("test-connection"),
  }),
  z.object({
    action: z.literal("import-leads"),
    limit: z.number().int().min(1).max(5000).optional(),
    updateExisting: z.boolean().optional(),
  }),
]);

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user || (session.user as { role?: string }).role !== "ADMIN") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const closeKeyResult = await resolveCloseApiKey();
    if (!closeKeyResult.apiKey) {
      return NextResponse.json(
        { error: closeKeyResult.error || "Close API key not configured" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { action } = parsed.data;

    switch (action) {
      case "test-connection": {
        const statuses = await getLeadStatuses();
        return NextResponse.json({
          connected: true,
          statusCount: statuses.length,
        });
      }

      case "setup": {
        const result = await runCloseSetup();
        return NextResponse.json({
          message: "Close CRM setup complete",
          fieldMap: result.fieldMap,
          smartViewCount: result.smartViews.length,
        });
      }

      case "setup-fields": {
        const fieldMap = await ensureCustomFields();
        return NextResponse.json({
          message: "Custom fields configured",
          fieldMap,
        });
      }

      case "setup-smart-views": {
        const views = await ensureSmartViews();
        return NextResponse.json({
          message: "Smart views configured",
          views: views.map((v) => ({ id: v.id, name: v.name })),
        });
      }

      case "create-smart-view": {
        const view = await createSmartView({
          name: parsed.data.name,
          query: parsed.data.query,
        });
        return NextResponse.json({
          message: "Smart view created",
          view: { id: view.id, name: view.name },
        });
      }

      case "delete-smart-view": {
        const viewId = (parsed.data as { id: string }).id;
        await deleteSmartView(viewId);
        // Also remove from cache
        const cached = await prisma.systemSetting.findUnique({
          where: { key: "close_smart_views" },
        });
        if (cached) {
          try {
            const views = JSON.parse(cached.value) as Array<{ id: string; name: string }>;
            const updated = views.filter((v) => v.id !== viewId);
            await prisma.systemSetting.update({
              where: { key: "close_smart_views" },
              data: { value: JSON.stringify(updated) },
            });
          } catch { /* ignore */ }
        }
        return NextResponse.json({ message: "Smart view deleted" });
      }

      case "update-tags": {
        await updateTagChoices(parsed.data.tags);
        // Cache the tag choices
        await prisma.systemSetting.upsert({
          where: { key: "close_tag_choices" },
          create: { key: "close_tag_choices", value: JSON.stringify(parsed.data.tags) },
          update: { value: JSON.stringify(parsed.data.tags) },
        });
        return NextResponse.json({
          message: "Tag choices updated",
          tags: parsed.data.tags,
        });
      }

      case "update-sync-config": {
        const nextSmartViewId = parsed.data.smartViewId?.trim() || "";
        const nextSmartViewName = parsed.data.smartViewName?.trim() || "";
        const normalizedTags = [...new Set(
          parsed.data.tags
            .map((tag) => tag.trim())
            .filter(Boolean)
        )];

        await prisma.systemSetting.upsert({
          where: { key: "close_sync_target_smart_view_id" },
          create: { key: "close_sync_target_smart_view_id", value: nextSmartViewId },
          update: { value: nextSmartViewId },
        });

        await prisma.systemSetting.upsert({
          where: { key: "close_sync_target_smart_view_name" },
          create: { key: "close_sync_target_smart_view_name", value: nextSmartViewName },
          update: { value: nextSmartViewName },
        });

        await prisma.systemSetting.upsert({
          where: { key: "close_sync_default_tags" },
          create: {
            key: "close_sync_default_tags",
            value: JSON.stringify(normalizedTags),
          },
          update: { value: JSON.stringify(normalizedTags) },
        });

        return NextResponse.json({
          message: "Close sync destination updated",
          syncTargetSmartViewId: nextSmartViewId || null,
          syncTargetSmartViewName: nextSmartViewName || null,
          syncDefaultTags: normalizedTags,
        });
      }

      case "sync-statuses": {
        await prisma.systemSetting.upsert({
          where: { key: "close_status_mapping" },
          create: {
            key: "close_status_mapping",
            value: JSON.stringify(parsed.data.mapping),
          },
          update: { value: JSON.stringify(parsed.data.mapping) },
        });
        return NextResponse.json({
          message: "Status mapping saved",
          mapping: parsed.data.mapping,
        });
      }

      case "import-leads": {
        const importResult = await importLeadsFromClose({
          userId: session.user.id,
          maxLeads: parsed.data.limit ?? 1000,
          updateExisting: parsed.data.updateExisting ?? true,
        });

        return NextResponse.json({
          message: `Close import complete: ${importResult.imported} imported, ${importResult.updated} updated`,
          ...importResult,
        });
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    console.error("Close admin action error:", error);
    const status = error instanceof CloseApiError ? error.statusCode : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status }
    );
  }
}
