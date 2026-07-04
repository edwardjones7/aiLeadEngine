"use client";

import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import {
  ArrowRightLeft,
  CheckCircle,
  XCircle,
  Loader2,
  Settings,
  Eye,
  Tag,
  Plus,
  Trash2,
  RefreshCw,
  Zap,
  Clock,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { LEAD_STATUSES, DEFAULT_CLOSE_TAGS } from "@/lib/constants";

// ============================================================
// Types
// ============================================================

interface CloseStatus {
  connected: boolean;
  hasApiKey: boolean;
  apiKeyError?: string | null;
  fieldMap: Record<string, string> | null;
  customFields: Array<{ id: string; name: string; type: string }>;
  smartViews: Array<{ id: string; name: string; query?: string }>;
  statuses: Array<{ id: string; label: string }>;
  statusMapping: Record<string, string>;
  tagChoices: string[];
  syncTargetSmartViewId: string | null;
  syncTargetSmartViewName: string | null;
  syncDefaultTags: string[];
  syncStats: {
    totalSynced: number;
    lastSyncedAt: string | null;
  };
  recentActivities: Array<{
    id: string;
    title: string;
    description: string | null;
    leadName: string | null;
    companyName: string | null;
    createdAt: string;
  }>;
}

// ============================================================
// Component
// ============================================================

export default function AdminClosePage() {
  const [data, setData] = useState<CloseStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Smart view form
  const [newViewName, setNewViewName] = useState("");
  const [newViewQuery, setNewViewQuery] = useState("");

  // Tag form
  const [newTag, setNewTag] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [syncTargetSmartViewId, setSyncTargetSmartViewId] = useState<string>("");
  const [syncTags, setSyncTags] = useState<string[]>([]);
  const [newSyncTag, setNewSyncTag] = useState("");

  // Status mapping
  const [statusMapping, setStatusMapping] = useState<Record<string, string>>({});

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/close");
      if (!res.ok) throw new Error("Failed to fetch");
      const json = await res.json();
      setData(json);
      setTags(json.tagChoices?.length > 0 ? json.tagChoices : [...DEFAULT_CLOSE_TAGS]);
      setStatusMapping(json.statusMapping || {});
      setSyncTargetSmartViewId(json.syncTargetSmartViewId || "");
      setSyncTags(Array.isArray(json.syncDefaultTags) ? json.syncDefaultTags : []);
    } catch {
      toast.error("Failed to load Close CRM data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const runAction = async (action: string, body?: Record<string, unknown>) => {
    setActionLoading(action);
    try {
      const res = await fetch("/api/admin/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...body }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Action failed");
        return null;
      }
      toast.success(json.message || "Action completed");
      await fetchData();
      return json;
    } catch {
      toast.error("An error occurred");
      return null;
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
      </div>
    );
  }

  const isConnected = data?.connected ?? false;
  const selectedSyncView =
    data?.smartViews?.find((view) => view.id === syncTargetSmartViewId) || null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Close CRM</h1>
          <p className="mt-1 text-sm text-gray-500">
            Manage CRM integration, custom fields, smart views, and tags.
          </p>
        </div>
        <Button
          onClick={() => runAction("setup")}
          disabled={actionLoading === "setup" || !data?.hasApiKey}
        >
          {actionLoading === "setup" ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Setting up...
            </>
          ) : (
            <>
              <Settings className="mr-2 h-4 w-4" />
              Run Full Setup
            </>
          )}
        </Button>
      </div>

      {/* Connection Status */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ArrowRightLeft className="h-4 w-4 text-gray-500" />
            Connection Status
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {isConnected ? (
                <div className="flex items-center gap-2 text-green-600">
                  <CheckCircle className="h-5 w-5" />
                  <span className="font-medium">Connected</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-red-500">
                  <XCircle className="h-5 w-5" />
                  <span className="font-medium">
                    {data?.hasApiKey
                      ? "Connection Failed"
                      : data?.apiKeyError
                        ? "Invalid API Key"
                        : "No API Key"}
                  </span>
                </div>
              )}
              {data?.syncStats && (
                <span className="text-sm text-gray-500">
                  {data.syncStats.totalSynced} leads synced
                  {data.syncStats.lastSyncedAt && (
                    <> — Last: {new Date(data.syncStats.lastSyncedAt).toLocaleDateString()}</>
                  )}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => runAction("test-connection")}
                disabled={actionLoading === "test-connection" || !data?.hasApiKey}
              >
                {actionLoading === "test-connection" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Test Connection"
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  runAction("import-leads", {
                    limit: 1000,
                    updateExisting: true,
                  })
                }
                disabled={actionLoading === "import-leads" || !isConnected}
              >
                {actionLoading === "import-leads" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                Import Leads from Close
              </Button>
            </div>
          </div>
          {!data?.hasApiKey && (
            <p className="mt-2 text-sm text-gray-500">
              {data?.apiKeyError || "Add your Close API key in Settings → API Keys to enable CRM integration."}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Custom Fields */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Zap className="h-4 w-4 text-gray-500" />
            Custom Fields
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data?.fieldMap ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {data.customFields.map((field) => (
                  <div
                    key={field.id}
                    className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2"
                  >
                    <p className="text-sm font-medium text-gray-900">
                      {field.name.replace("Lead Engine: ", "")}
                    </p>
                    <p className="text-xs text-gray-500">{field.type}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-green-600">
                All custom fields are configured and mapped.
              </p>
            </div>
          ) : (
            <div className="text-center py-4">
              <p className="text-sm text-gray-500 mb-3">
                Custom fields have not been set up yet.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => runAction("setup-fields")}
                disabled={actionLoading === "setup-fields" || !isConnected}
              >
                {actionLoading === "setup-fields" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="mr-2 h-4 w-4" />
                )}
                Setup Custom Fields
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Smart Views */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Eye className="h-4 w-4 text-gray-500" />
            Smart Views
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Existing views */}
          {data?.smartViews && data.smartViews.length > 0 ? (
            <div className="space-y-2">
              {data.smartViews
                .filter((v) => v.name.startsWith("Lead Engine:"))
                .map((view) => (
                  <div
                    key={view.id}
                    className="flex items-center justify-between rounded-md border border-gray-200 px-3 py-2"
                  >
                    <div>
                      <p className="text-sm font-medium text-gray-900">{view.name}</p>
                      {view.query && (
                        <p className="text-xs text-gray-500 font-mono">{view.query}</p>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => runAction("delete-smart-view", { id: view.id })}
                      disabled={actionLoading === "delete-smart-view"}
                    >
                      <Trash2 className="h-4 w-4 text-gray-400 hover:text-red-500" />
                    </Button>
                  </div>
                ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500">
              No Lead Engine smart views found.
            </p>
          )}

          <Separator />

          {/* Create new view */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-gray-700">Create Smart View</h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs text-gray-600">Name</Label>
                <Input
                  value={newViewName}
                  onChange={(e) => setNewViewName(e.target.value)}
                  placeholder="Lead Engine: My View"
                  className="h-9"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-gray-600">Query</Label>
                <Input
                  value={newViewQuery}
                  onChange={(e) => setNewViewQuery(e.target.value)}
                  placeholder='custom."Lead Engine: Timing" = "Hot"'
                  className="h-9 font-mono text-sm"
                />
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                if (!newViewName || !newViewQuery) {
                  toast.error("Name and query are required");
                  return;
                }
                await runAction("create-smart-view", {
                  name: newViewName,
                  query: newViewQuery,
                });
                setNewViewName("");
                setNewViewQuery("");
              }}
              disabled={actionLoading === "create-smart-view" || !isConnected}
            >
              {actionLoading === "create-smart-view" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Plus className="mr-2 h-4 w-4" />
              )}
              Create View
            </Button>
          </div>

          <Separator />

          {/* Setup defaults button */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => runAction("setup-smart-views")}
            disabled={actionLoading === "setup-smart-views" || !isConnected}
          >
            {actionLoading === "setup-smart-views" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Setup Default Views
          </Button>
        </CardContent>
      </Card>

      {/* Sync Destination */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ArrowRightLeft className="h-4 w-4 text-gray-500" />
            Sync Destination
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-gray-500">
            Choose a default Smart View destination label and tags that are applied whenever leads are synced to Close.
          </p>

          <div className="space-y-1">
            <Label className="text-xs text-gray-600">Target Smart View</Label>
            <select
              value={syncTargetSmartViewId}
              onChange={(e) => setSyncTargetSmartViewId(e.target.value)}
              className="h-9 w-full rounded-md border border-gray-200 bg-surface px-3 text-sm"
            >
              <option value="">-- No default view --</option>
              {data?.smartViews?.map((view) => (
                <option key={view.id} value={view.id}>
                  {view.name}
                </option>
              ))}
            </select>
            {selectedSyncView?.query && (
              <p className="text-xs text-gray-500 font-mono">{selectedSyncView.query}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-xs text-gray-600">Default Sync Tags</Label>
            <div className="flex flex-wrap gap-2">
              {syncTags.map((tag) => (
                <Badge key={tag} variant="secondary" className="gap-1 pr-1">
                  {tag}
                  <button
                    type="button"
                    onClick={() => setSyncTags((prev) => prev.filter((t) => t !== tag))}
                    className="ml-1 rounded-full p-0.5 hover:bg-gray-300"
                  >
                    <XCircle className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={newSyncTag}
                onChange={(e) => setNewSyncTag(e.target.value)}
                placeholder="priority-tier-1"
                className="h-9 max-w-xs"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newSyncTag.trim()) {
                    const tag = newSyncTag.trim();
                    setSyncTags((prev) => (prev.includes(tag) ? prev : [...prev, tag]));
                    setNewSyncTag("");
                  }
                }}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const tag = newSyncTag.trim();
                  if (!tag) return;
                  setSyncTags((prev) => (prev.includes(tag) ? prev : [...prev, tag]));
                  setNewSyncTag("");
                }}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <Button
            size="sm"
            onClick={() =>
              runAction("update-sync-config", {
                smartViewId: syncTargetSmartViewId || null,
                smartViewName: selectedSyncView?.name || null,
                tags: syncTags,
              })
            }
            disabled={actionLoading === "update-sync-config" || !isConnected}
          >
            {actionLoading === "update-sync-config" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Save Sync Destination
          </Button>
        </CardContent>
      </Card>

      {/* Tags */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Tag className="h-4 w-4 text-gray-500" />
            Tag Choices
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-gray-500">
            These tags are available as choices on the &quot;Lead Engine: Tags&quot; custom field in Close.
            Tags are auto-applied based on lead properties during sync.
          </p>

          {/* Tag list */}
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <Badge
                key={tag}
                variant="secondary"
                className="gap-1 pr-1"
              >
                {tag}
                <button
                  type="button"
                  onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                  className="ml-1 rounded-full p-0.5 hover:bg-gray-300"
                >
                  <XCircle className="h-3 w-3" />
                </button>
              </Badge>
            ))}
          </div>

          {/* Add tag */}
          <div className="flex gap-2">
            <Input
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              placeholder="new-tag-name"
              className="h-9 max-w-xs"
              onKeyDown={(e) => {
                if (e.key === "Enter" && newTag.trim()) {
                  setTags((prev) => [...prev, newTag.trim()]);
                  setNewTag("");
                }
              }}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (newTag.trim()) {
                  setTags((prev) => [...prev, newTag.trim()]);
                  setNewTag("");
                }
              }}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>

          {/* Save tags */}
          <Button
            size="sm"
            onClick={() => runAction("update-tags", { tags })}
            disabled={actionLoading === "update-tags" || !isConnected}
          >
            {actionLoading === "update-tags" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Save Tag Choices to Close
          </Button>
        </CardContent>
      </Card>

      {/* Status Mapping */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ArrowRightLeft className="h-4 w-4 text-gray-500" />
            Status Mapping
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-gray-500">
            Map Close CRM lead statuses to Overlord statuses for reverse sync.
          </p>

          {data?.statuses && data.statuses.length > 0 ? (
            <div className="space-y-2">
              {data.statuses.map((closeStatus) => (
                <div
                  key={closeStatus.id}
                  className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2"
                >
                  <span className="w-40 text-sm font-medium text-gray-900 truncate">
                    {closeStatus.label}
                  </span>
                  <ArrowRightLeft className="h-4 w-4 text-gray-400 shrink-0" />
                  <select
                    value={statusMapping[closeStatus.id] || ""}
                    onChange={(e) =>
                      setStatusMapping((prev) => ({
                        ...prev,
                        [closeStatus.id]: e.target.value,
                      }))
                    }
                    className="h-9 rounded-md border border-gray-200 bg-surface px-3 text-sm"
                  >
                    <option value="">-- No mapping --</option>
                    {LEAD_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
              <Button
                size="sm"
                onClick={() => runAction("sync-statuses", { mapping: statusMapping })}
                disabled={actionLoading === "sync-statuses"}
              >
                {actionLoading === "sync-statuses" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                Save Status Mapping
              </Button>
            </div>
          ) : (
            <p className="text-sm text-gray-500">
              {isConnected
                ? "No lead statuses found in Close."
                : "Connect to Close to configure status mapping."}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Recent Sync Activity */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4 text-gray-500" />
            Recent Sync Activity
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data?.recentActivities && data.recentActivities.length > 0 ? (
            <div className="space-y-2">
              {data.recentActivities.map((activity) => (
                <div
                  key={activity.id}
                  className="flex items-center justify-between rounded-md border border-gray-100 px-3 py-2"
                >
                  <div>
                    <p className="text-sm text-gray-900">
                      {activity.leadName && (
                        <span className="font-medium">{activity.leadName}</span>
                      )}
                      {activity.companyName && (
                        <span className="text-gray-500"> at {activity.companyName}</span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500">{activity.title}</p>
                  </div>
                  <span className="text-xs text-gray-400 shrink-0">
                    {new Date(activity.createdAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500">No recent sync activity.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
