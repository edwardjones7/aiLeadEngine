"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Rocket,
  Settings2,
  Loader2,
  Search,
  Sparkles,
  Globe,
  FileText,
  Users,
  Save,
  CheckCircle2,
  Play,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";

interface IcpOption {
  id: string;
  name: string;
  isActive: boolean;
  scoreThreshold: number;
}

interface PipelineControlProps {
  icps: IcpOption[];
  isRunning: boolean;
  initialSettings?: Record<string, string>;
  onStarted?: (jobId: string) => void;
}

const COMING_SOON_SOURCES = [
  "ZoomInfo",
  "Hunter.io",
  "LinkedIn Sales Nav",
  "Clearbit",
];

interface ApifyActorPreset {
  actorId: string;
  label: string;
  description: string;
}

const APIFY_DISCOVERY_PRESETS: ApifyActorPreset[] = [
  {
    actorId: "silentflow/linkedin-sales-navigator-scraper",
    label: "LinkedIn Sales Navigator Scraper",
    description: "Discover ICP contacts from Sales Navigator searches and saved lists.",
  },
  {
    actorId: "scraper-engine/linkedin-company-profile-scraper",
    label: "LinkedIn Company Profile Scraper",
    description: "Collect company profile data that can seed account discovery.",
  },
  {
    actorId: "pear_fight/crunchbase-scraper",
    label: "Crunchbase Scraper",
    description: "Pull startup/company intelligence for net-new account discovery.",
  },
];

const APIFY_ENRICHMENT_PRESETS: ApifyActorPreset[] = [
  {
    actorId: "apify/website-content-crawler",
    label: "Website Content Crawler",
    description: "Crawl target company websites for richer context and messaging angles.",
  },
  {
    actorId: "builtwith/builtwith-official-technology-scraper",
    label: "BuiltWith Official Technology Scraper",
    description: "Enrich accounts with verified web technology stack data.",
  },
  {
    actorId: "pro100chok/similarweb-scraper",
    label: "SimilarWeb Scraper",
    description: "Add traffic and market footprint signals to enrichment context.",
  },
  {
    actorId: "zen-studio/software-review-scraper",
    label: "Software Review Scraper (G2/Capterra/TrustRadius/Gartner)",
    description: "Pull external review signals for product sentiment and category fit.",
  },
];

function parseApifyActorIds(value: string | undefined): string[] {
  if (!value) return [];

  const seen = new Set<string>();
  const ids: string[] = [];

  for (const part of value.split(/[\n,]+/)) {
    const normalized = part.trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    ids.push(normalized);
  }

  return ids;
}

function splitPresetAndCustomActorIds(
  storedValue: string | undefined,
  presets: ApifyActorPreset[]
): { presetIds: string[]; customIdsText: string } {
  const allIds = parseApifyActorIds(storedValue);
  const presetSet = new Set(presets.map((preset) => preset.actorId));
  const selectedPresetIds = presets
    .filter((preset) => allIds.includes(preset.actorId))
    .map((preset) => preset.actorId);
  const customIds = allIds.filter((id) => !presetSet.has(id));

  return {
    presetIds: selectedPresetIds,
    customIdsText: customIds.join(", "),
  };
}

function mergeApifyActorIds(
  selectedPresetIds: string[],
  customIdsText: string
): string[] {
  const merged = new Set<string>();
  for (const id of selectedPresetIds) {
    merged.add(id);
  }
  for (const id of parseApifyActorIds(customIdsText)) {
    merged.add(id);
  }
  return Array.from(merged);
}

function togglePresetSelection(
  currentIds: string[],
  actorId: string,
  enabled: boolean
): string[] {
  const next = new Set(currentIds);
  if (enabled) {
    next.add(actorId);
  } else {
    next.delete(actorId);
  }
  return Array.from(next);
}

function parseBooleanSetting(
  value: string | undefined,
  fallback: boolean
): boolean {
  if (value === undefined) return fallback;
  return value === "true";
}

function parseNumberSetting(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (value === undefined) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function PipelineControl({
  icps,
  isRunning,
  initialSettings,
  onStarted,
}: PipelineControlProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Discovery config
  const activeIcp = icps.find((i) => i.isActive);
  const [selectedIcpId, setSelectedIcpId] = useState<string>(
    activeIcp?.id || icps[0]?.id || ""
  );
  const [maxLeads, setMaxLeads] = useState(
    parseNumberSetting(initialSettings?.pipelineDefaultMaxLeads, 50, 10, 500)
  );

  // Enrichment source toggles
  const [webScraping, setWebScraping] = useState(
    // Default ON — website scraping (free) is the main source of owner names + emails.
    parseBooleanSetting(initialSettings?.enrichmentWebScraping, true)
  );
  const [socialIntel, setSocialIntel] = useState(
    parseBooleanSetting(initialSettings?.enrichmentSocialIntel, false)
  );
  const [apifyDiscoveryEnabled, setApifyDiscoveryEnabled] = useState(
    parseBooleanSetting(initialSettings?.apifyDiscoveryEnabled, false)
  );
  const [selectedDiscoveryPresetIds, setSelectedDiscoveryPresetIds] = useState<
    string[]
  >(
    splitPresetAndCustomActorIds(
      initialSettings?.apifyDiscoveryActorId,
      APIFY_DISCOVERY_PRESETS
    ).presetIds
  );
  const [customDiscoveryActorIds, setCustomDiscoveryActorIds] = useState(
    splitPresetAndCustomActorIds(
      initialSettings?.apifyDiscoveryActorId,
      APIFY_DISCOVERY_PRESETS
    ).customIdsText
  );
  const [apifyEnrichmentEnabled, setApifyEnrichmentEnabled] = useState(
    parseBooleanSetting(initialSettings?.apifyEnrichmentEnabled, false)
  );
  const [selectedEnrichmentPresetIds, setSelectedEnrichmentPresetIds] = useState<
    string[]
  >(
    splitPresetAndCustomActorIds(
      initialSettings?.apifyEnrichmentActorId,
      APIFY_ENRICHMENT_PRESETS
    ).presetIds
  );
  const [customEnrichmentActorIds, setCustomEnrichmentActorIds] = useState(
    splitPresetAndCustomActorIds(
      initialSettings?.apifyEnrichmentActorId,
      APIFY_ENRICHMENT_PRESETS
    ).customIdsText
  );
  const [autoSaveDefaults, setAutoSaveDefaults] = useState(
    parseBooleanSetting(initialSettings?.pipelineAutoSaveDefaults, false)
  );
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [savedDefaults, setSavedDefaults] = useState(false);

  // Pipeline options — default OFF (both require Apollo/Close, which aren't used here)
  const [expandCompanies, setExpandCompanies] = useState(
    parseBooleanSetting(initialSettings?.pipelineDefaultExpandCompanies, false)
  );
  const [expandTopN, setExpandTopN] = useState(
    parseNumberSetting(initialSettings?.pipelineDefaultExpandTopN, 5, 1, 20)
  );
  const [syncToClose, setSyncToClose] = useState(
    parseBooleanSetting(initialSettings?.pipelineDefaultSyncToClose, false)
  );

  // Quick action state
  const [quickAction, setQuickAction] = useState<string | null>(null);
  const router = useRouter();
  const didMountRef = useRef(false);

  const apifyDiscoveryActorIds = useMemo(
    () => mergeApifyActorIds(selectedDiscoveryPresetIds, customDiscoveryActorIds),
    [selectedDiscoveryPresetIds, customDiscoveryActorIds]
  );

  const apifyEnrichmentActorIds = useMemo(
    () =>
      mergeApifyActorIds(selectedEnrichmentPresetIds, customEnrichmentActorIds),
    [selectedEnrichmentPresetIds, customEnrichmentActorIds]
  );

  const apifyDiscoveryActorId = useMemo(
    () => apifyDiscoveryActorIds.join(", "),
    [apifyDiscoveryActorIds]
  );

  const apifyEnrichmentActorId = useMemo(
    () => apifyEnrichmentActorIds.join(", "),
    [apifyEnrichmentActorIds]
  );

  const selectedIcp = icps.find((i) => i.id === selectedIcpId);

  const validateApifyConfig = (mode: "discover" | "enrich" | "full"): boolean => {
    if ((mode === "discover" || mode === "full") && apifyDiscoveryEnabled && !apifyDiscoveryActorId.trim()) {
      setError("Apify discovery is enabled but actor ID is empty.");
      return false;
    }
    if ((mode === "enrich" || mode === "full" || mode === "discover") && apifyEnrichmentEnabled && !apifyEnrichmentActorId.trim()) {
      setError("Apify enrichment is enabled but actor ID is empty.");
      return false;
    }
    return true;
  };

  const hasMissingApifyActorId =
    (apifyDiscoveryEnabled && !apifyDiscoveryActorId.trim()) ||
    (apifyEnrichmentEnabled && !apifyEnrichmentActorId.trim());

  const persistDefaults = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;

      if (!silent) {
        setSavingDefaults(true);
      }
      setSavedDefaults(false);

      try {
        const res = await fetch("/api/admin/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            enrichmentWebScraping: String(webScraping),
            enrichmentSocialIntel: String(socialIntel),
            apifyDiscoveryEnabled: String(apifyDiscoveryEnabled),
            apifyDiscoveryActorId,
            apifyEnrichmentEnabled: String(apifyEnrichmentEnabled),
            apifyEnrichmentActorId,
            pipelineAutoSaveDefaults: String(autoSaveDefaults),
            pipelineDefaultMaxLeads: String(maxLeads),
            pipelineDefaultExpandCompanies: String(expandCompanies),
            pipelineDefaultExpandTopN: String(expandTopN),
            pipelineDefaultSyncToClose: String(syncToClose),
          }),
        });
        if (!res.ok) throw new Error("Failed to save");
        setSavedDefaults(true);
        setTimeout(() => setSavedDefaults(false), 2000);
      } catch {
        if (!silent) {
          setError("Failed to save pipeline defaults");
        }
      } finally {
        if (!silent) {
          setSavingDefaults(false);
        }
      }
    },
    [
      autoSaveDefaults,
      webScraping,
      socialIntel,
      apifyDiscoveryEnabled,
      apifyDiscoveryActorId,
      apifyEnrichmentEnabled,
      apifyEnrichmentActorId,
      maxLeads,
      expandCompanies,
      expandTopN,
      syncToClose,
    ]
  );

  const runQuickAction = async (
    action: string,
    endpoint: string,
    body: Record<string, unknown>
  ) => {
    setQuickAction(action);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Failed to start ${action}`);
        return;
      }
      onStarted?.(data.jobId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to start ${action}`);
    } finally {
      setQuickAction(null);
    }
  };

  const handleDiscoverOnly = () =>
    validateApifyConfig("discover") &&
    runQuickAction("discover", "/api/leads/discover", {
      icpId: selectedIcpId || undefined,
      maxLeads,
      enrichmentWebScraping: webScraping,
      enrichmentSocialIntel: socialIntel,
      apifyDiscoveryEnabled,
      apifyDiscoveryActorId: apifyDiscoveryActorId || undefined,
      apifyEnrichmentEnabled,
      apifyEnrichmentActorId: apifyEnrichmentActorId || undefined,
    });

  const handleEnrichAll = async () => {
    if (!validateApifyConfig("enrich")) return;
    setQuickAction("enrich");
    setError(null);
    try {
      // Fetch all qualified/discovered leads that need enrichment
      const res = await fetch("/api/leads/ids?status=QUALIFIED,DISCOVERED&limit=500");
      const data = await res.json();
      if (!res.ok || !data.ids?.length) {
        setError(data.error || "No leads found to enrich");
        setQuickAction(null);
        return;
      }
      await runQuickAction("enrich", "/api/leads/bulk-enrich", {
        ids: data.ids,
        enrichmentWebScraping: webScraping,
        enrichmentSocialIntel: socialIntel,
        apifyEnrichmentEnabled,
        apifyEnrichmentActorId: apifyEnrichmentActorId || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start enrichment");
      setQuickAction(null);
    }
  };

  const handleSaveDefaults = async () => {
    if (!validateApifyConfig("full")) return;
    await persistDefaults();
  };

  const handleSaveDiscoverySources = async () => {
    if (!validateApifyConfig("discover")) return;
    await persistDefaults();
  };

  const handleSaveEnrichmentSources = async () => {
    if (!validateApifyConfig("enrich")) return;
    await persistDefaults();
  };

  const handleStart = async () => {
    if (!validateApifyConfig("full")) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/pipeline/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          icpId: selectedIcpId || undefined,
          maxLeads,
          expandCompanies,
          expandTopN,
          syncToClose,
          enrichmentWebScraping: webScraping,
          enrichmentSocialIntel: socialIntel,
          apifyDiscoveryEnabled,
          apifyDiscoveryActorId: apifyDiscoveryActorId || undefined,
          apifyEnrichmentEnabled,
          apifyEnrichmentActorId: apifyEnrichmentActorId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to start pipeline");
        return;
      }
      onStarted?.(data.jobId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start pipeline");
    } finally {
      setLoading(false);
    }
  };

  // Estimated cost per lead
  const costPerLead = 0.04 + (webScraping ? 0.01 : 0) + (socialIntel ? 0.03 : 0);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (!autoSaveDefaults) return;
    if (hasMissingApifyActorId) return;

    const timer = setTimeout(() => {
      void persistDefaults({ silent: true });
    }, 500);

    return () => clearTimeout(timer);
  }, [
    autoSaveDefaults,
    hasMissingApifyActorId,
    persistDefaults,
  ]);

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Pipeline Command Center
          </h1>
          <p className="text-sm text-gray-500">
            Configure and launch the full SDR pipeline
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <span>Est. cost:</span>
          <Badge variant="outline" className="font-mono">
            ~${(costPerLead * maxLeads).toFixed(2)} for {maxLeads} leads
          </Badge>
        </div>
      </div>

      {/* Three-card layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Discovery Sources */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Search className="h-4 w-4 text-blue-600" />
              Discovery Sources
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {/* Primary discovery source - active */}
            <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 p-2.5">
              <div className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-green-500" />
                <span className="text-sm font-medium">Google Maps (Apify)</span>
              </div>
              <Badge className="bg-green-100 text-green-700 border-green-200 text-[10px]">
                Active
              </Badge>
            </div>

            {/* Apify Discovery Actor */}
            <div className="rounded-lg border border-gray-200 bg-white p-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Play className="h-4 w-4 text-sky-600" />
                    <span className="text-sm font-medium">Apify Discovery Actor</span>
                  </div>
                  <p className="text-[11px] text-gray-400 mt-0.5 ml-6">
                    Optional actor(s) for additional discovery coverage
                  </p>
                </div>
                <Switch
                  checked={apifyDiscoveryEnabled}
                  onCheckedChange={setApifyDiscoveryEnabled}
                />
              </div>
              {apifyDiscoveryEnabled && (
                <div className="mt-2 ml-6 space-y-2">
                  <div className="space-y-1.5">
                    <Label className="text-[11px] uppercase tracking-wide text-gray-500">
                      Preset Actors
                    </Label>
                    {APIFY_DISCOVERY_PRESETS.map((preset) => {
                      const selected = selectedDiscoveryPresetIds.includes(
                        preset.actorId
                      );
                      return (
                        <div
                          key={preset.actorId}
                          className={`flex items-start justify-between rounded-md border px-2 py-1.5 ${selected ? "border-sky-200 bg-sky-50/50" : "border-gray-200 bg-gray-50/60"}`}
                        >
                          <div className="pr-2">
                            <p className="text-xs font-medium text-gray-700">
                              {preset.label}
                            </p>
                            <p className="text-[10px] text-gray-500">
                              {preset.description}
                            </p>
                            <p className="text-[10px] font-mono text-gray-400">
                              {preset.actorId}
                            </p>
                          </div>
                          <Switch
                            checked={selected}
                            onCheckedChange={(enabled) =>
                              setSelectedDiscoveryPresetIds((current) =>
                                togglePresetSelection(
                                  current,
                                  preset.actorId,
                                  enabled
                                )
                              )
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] uppercase tracking-wide text-gray-500">
                      Custom Actor IDs
                    </Label>
                    <Input
                      value={customDiscoveryActorIds}
                      onChange={(e) =>
                        setCustomDiscoveryActorIds(e.target.value)
                      }
                      placeholder="actor/one, task:username/task-name"
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <Input
                    value={apifyDiscoveryActorId}
                    readOnly
                    className="h-8 text-xs font-mono bg-gray-50"
                  />
                  <p className="text-[10px] text-gray-500">
                    Final discovery actors ({apifyDiscoveryActorIds.length})
                  </p>
                  <p className="text-[10px] text-gray-500">
                    Use <span className="font-mono">task:</span> prefix to run an Apify Task with saved input.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={handleSaveDiscoverySources}
                    disabled={savingDefaults}
                  >
                    {savingDefaults ? (
                      <>
                        <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="mr-1.5 h-3 w-3" />
                        Save Discovery Source
                      </>
                    )}
                  </Button>
                </div>
              )}
            </div>

            {/* Coming soon sources */}
            {COMING_SOON_SOURCES.map((name) => (
              <div
                key={name}
                className="flex items-center justify-between rounded-lg border border-gray-100 bg-gray-50/50 p-2.5 opacity-40"
              >
                <div className="flex items-center gap-2">
                  <div className="h-2 w-2 rounded-full bg-gray-300" />
                  <span className="text-sm text-gray-400">{name}</span>
                </div>
                <Badge
                  variant="outline"
                  className="text-[10px] text-gray-400 border-gray-200"
                >
                  Soon
                </Badge>
              </div>
            ))}

            <Separator />

            {/* ICP Selector */}
            <div className="space-y-1.5">
              <Label className="text-xs text-gray-600">Target ICP</Label>
              <Select value={selectedIcpId} onValueChange={setSelectedIcpId}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Select ICP..." />
                </SelectTrigger>
                <SelectContent>
                  {icps.map((icp) => (
                    <SelectItem key={icp.id} value={icp.id}>
                      {icp.name}
                      {icp.isActive && (
                        <span className="ml-2 text-xs text-green-600">
                          (active)
                        </span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Max Leads Slider */}
            <div className="space-y-1.5">
              <Label className="text-xs text-gray-600">
                Max Leads to Discover
              </Label>
              <div className="flex items-center gap-3">
                <Slider
                  value={[maxLeads]}
                  onValueChange={([v]) => setMaxLeads(v)}
                  min={10}
                  max={500}
                  step={10}
                  className="flex-1"
                />
                <span className="text-sm font-medium text-gray-700 w-10 text-right tabular-nums">
                  {maxLeads}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Enrichment Sources */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-amber-600" />
              Enrichment Sources
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {/* Web Search (Serper) - always on */}
            <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 p-2.5">
              <div>
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-blue-600" />
                  <span className="text-sm font-medium">Web Search</span>
                </div>
                <p className="text-[11px] text-gray-400 mt-0.5 ml-6">
                  Serper (Google) — 4 queries/lead
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-gray-400">~$0.04</span>
                <Switch checked={true} disabled className="opacity-50" />
              </div>
            </div>

            {/* Website Scraping */}
            <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-2.5">
              <div>
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-purple-600" />
                  <span className="text-sm font-medium">Website Scraping</span>
                </div>
                <p className="text-[11px] text-gray-400 mt-0.5 ml-6">
                  Jina Reader / Firecrawl
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-gray-400">~$0.01</span>
                <Switch
                  checked={webScraping}
                  onCheckedChange={setWebScraping}
                />
              </div>
            </div>

            {/* Social Intelligence */}
            <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-2.5">
              <div>
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-sky-600" />
                  <span className="text-sm font-medium">
                    Social Intelligence
                  </span>
                </div>
                <p className="text-[11px] text-gray-400 mt-0.5 ml-6">
                  LinkedIn + Twitter via Serper
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-gray-400">~$0.03</span>
                <Switch
                  checked={socialIntel}
                  onCheckedChange={setSocialIntel}
                />
              </div>
            </div>

            {/* Apify Enrichment Source */}
            <div className="rounded-lg border border-gray-200 bg-white p-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Play className="h-4 w-4 text-indigo-600" />
                    <span className="text-sm font-medium">Apify Enrichment</span>
                  </div>
                  <p className="text-[11px] text-gray-400 mt-0.5 ml-6">
                    Pull extra research context from an Apify actor
                  </p>
                </div>
                <Switch
                  checked={apifyEnrichmentEnabled}
                  onCheckedChange={setApifyEnrichmentEnabled}
                />
              </div>
              {apifyEnrichmentEnabled && (
                <div className="mt-2 ml-6 space-y-2">
                  <div className="space-y-1.5">
                    <Label className="text-[11px] uppercase tracking-wide text-gray-500">
                      Preset Actors
                    </Label>
                    {APIFY_ENRICHMENT_PRESETS.map((preset) => {
                      const selected = selectedEnrichmentPresetIds.includes(
                        preset.actorId
                      );
                      return (
                        <div
                          key={preset.actorId}
                          className={`flex items-start justify-between rounded-md border px-2 py-1.5 ${selected ? "border-indigo-200 bg-indigo-50/50" : "border-gray-200 bg-gray-50/60"}`}
                        >
                          <div className="pr-2">
                            <p className="text-xs font-medium text-gray-700">
                              {preset.label}
                            </p>
                            <p className="text-[10px] text-gray-500">
                              {preset.description}
                            </p>
                            <p className="text-[10px] font-mono text-gray-400">
                              {preset.actorId}
                            </p>
                          </div>
                          <Switch
                            checked={selected}
                            onCheckedChange={(enabled) =>
                              setSelectedEnrichmentPresetIds((current) =>
                                togglePresetSelection(
                                  current,
                                  preset.actorId,
                                  enabled
                                )
                              )
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] uppercase tracking-wide text-gray-500">
                      Custom Actor IDs
                    </Label>
                    <Input
                      value={customEnrichmentActorIds}
                      onChange={(e) =>
                        setCustomEnrichmentActorIds(e.target.value)
                      }
                      placeholder="actor/one, task:username/task-name"
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <Input
                    value={apifyEnrichmentActorId}
                    readOnly
                    className="h-8 text-xs font-mono bg-gray-50"
                  />
                  <p className="text-[10px] text-gray-500">
                    Final enrichment actors ({apifyEnrichmentActorIds.length})
                  </p>
                  <p className="text-[10px] text-gray-500">
                    Use <span className="font-mono">task:</span> prefix to run an Apify Task with saved input.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={handleSaveEnrichmentSources}
                    disabled={savingDefaults}
                  >
                    {savingDefaults ? (
                      <>
                        <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="mr-1.5 h-3 w-3" />
                        Save Enrichment Source
                      </>
                    )}
                  </Button>
                </div>
              )}
            </div>

            <Separator />

            {/* Auto-save toggle */}
            <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-2.5">
              <div>
                <Label className="text-xs font-medium text-gray-700">
                  Auto-save Pipeline Defaults
                </Label>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Persist source + pipeline options on change
                </p>
              </div>
              <Switch
                checked={autoSaveDefaults}
                onCheckedChange={setAutoSaveDefaults}
              />
            </div>

            {/* Save as defaults */}
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={handleSaveDefaults}
              disabled={savingDefaults}
            >
              {savedDefaults ? (
                <>
                  <CheckCircle2 className="mr-2 h-3 w-3 text-green-600" />
                  Saved
                </>
              ) : savingDefaults ? (
                <>
                  <Loader2 className="mr-2 h-3 w-3 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="mr-2 h-3 w-3" />
                  Save as Defaults
                </>
              )}
            </Button>

            <p className="text-[11px] text-gray-400 text-center">
              {webScraping || socialIntel || apifyEnrichmentEnabled
                ? "Enrichment will be slower but more thorough"
                : "Fast mode — web search only"}
            </p>
          </CardContent>
        </Card>

        {/* Card 3: Pipeline Options */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Settings2 className="h-4 w-4 text-gray-600" />
              Pipeline Options
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {/* Company Expansion */}
            <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-2.5">
              <div>
                <Label className="text-xs font-medium text-gray-700">
                  Company Expansion
                </Label>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Find more contacts at top companies
                </p>
              </div>
              <Switch
                checked={expandCompanies}
                onCheckedChange={setExpandCompanies}
              />
            </div>

            {expandCompanies && (
              <div className="ml-3 pl-3 border-l-2 border-gray-100">
                <Label className="text-xs text-gray-600">
                  Expand Top N Companies
                </Label>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={expandTopN}
                  onChange={(e) =>
                    setExpandTopN(parseInt(e.target.value) || 5)
                  }
                  className="h-8 w-24 mt-1"
                />
              </div>
            )}

            {/* Close CRM Sync */}
            <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-2.5">
              <div>
                <Label className="text-xs font-medium text-gray-700">
                  Close CRM Sync
                </Label>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Push enriched leads to Close
                </p>
              </div>
              <Switch
                checked={syncToClose}
                onCheckedChange={setSyncToClose}
              />
            </div>

            {/* Score Threshold */}
            {selectedIcp && (
              <div className="rounded-lg border border-gray-100 bg-gray-50 p-2.5">
                <Label className="text-xs text-gray-600">
                  ICP Score Threshold
                </Label>
                <p className="text-sm font-medium text-gray-900 mt-0.5">
                  {selectedIcp.scoreThreshold}/100
                </p>
                <p className="text-[11px] text-gray-400">
                  Leads scoring below this are disqualified
                </p>
              </div>
            )}

            {/* Pipeline Summary */}
            <Separator />

            <div className="text-[11px] text-gray-500 space-y-0.5">
              <p className="font-medium text-gray-700 text-xs">Pipeline flow:</p>
              <p>
                Discover (Google Maps) → ICP Score → Enrich
                {expandCompanies && " → Expand"}
                {syncToClose && " → Close CRM"}
              </p>
            </div>

            {/* Error Display */}
            {error && (
              <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}

            {/* Start Button */}
            <Button
              onClick={handleStart}
              disabled={loading || isRunning || !selectedIcpId}
              className="w-full bg-blue-600 hover:bg-blue-700"
              size="lg"
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Starting Pipeline...
                </>
              ) : isRunning ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Pipeline Running...
                </>
              ) : (
                <>
                  <Rocket className="mr-2 h-4 w-4" />
                  Run Full Pipeline
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Quick Actions Bar */}
      <Card className="border-dashed">
        <CardContent className="py-3 px-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 mr-1">
              <Zap className="h-4 w-4 text-amber-500" />
              <span className="text-xs font-medium text-gray-600">
                Quick Actions
              </span>
            </div>

            <Separator orientation="vertical" className="h-6" />

            {/* Discover Only */}
            <Button
              variant="outline"
              size="sm"
              onClick={handleDiscoverOnly}
              disabled={!!quickAction || isRunning || !selectedIcpId}
              className="text-xs"
            >
              {quickAction === "discover" ? (
                <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
              ) : (
                <Search className="mr-1.5 h-3 w-3" />
              )}
              Discover Only
            </Button>

            {/* Enrich All Qualified */}
            <Button
              variant="outline"
              size="sm"
              onClick={handleEnrichAll}
              disabled={!!quickAction || isRunning}
              className="text-xs"
            >
              {quickAction === "enrich" ? (
                <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="mr-1.5 h-3 w-3" />
              )}
              Enrich All Qualified
            </Button>

            {/* View Leads shortcut */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push("/leads?status=QUALIFIED")}
              className="text-xs text-gray-500"
            >
              <Users className="mr-1.5 h-3 w-3" />
              View Qualified Leads
            </Button>

            <div className="flex-1" />

            {/* Active source indicators */}
            <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
              <span>Sources:</span>
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                Serper
              </Badge>
              {webScraping && (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  Scraping
                </Badge>
              )}
              {socialIntel && (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  Social
                </Badge>
              )}
              {apifyDiscoveryEnabled && (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  Apify Discovery ({apifyDiscoveryActorIds.length})
                </Badge>
              )}
              {apifyEnrichmentEnabled && (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  Apify Enrichment ({apifyEnrichmentActorIds.length})
                </Badge>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
