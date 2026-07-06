"use client";

import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import {
  Save,
  Loader2,
  Key,
  Sliders,
  Eye,
  EyeOff,
  Sparkles,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";

interface SettingsData {
  // API Keys
  apolloApiKey: string;
  anthropicApiKey: string;
  geminiApiKey: string;
  instantlyApiKey: string;
  closeApiKey: string;
  closeWebhookSecret: string;
  apifyApiKey: string;
  tavilyApiKey: string;
  firecrawlApiKey: string;
  jinaApiKey: string;

  // System Config
  dailyDiscoveryLimit: string;
  icpScoreThreshold: string;
  enrichmentBatchSize: string;
  maxSequenceSteps: string;
  emailDelayDays: string;
  apifyDiscoveryEnabled: string;
  apifyDiscoveryActorId: string;
  apifyEnrichmentEnabled: string;
  apifyEnrichmentActorId: string;

  // Outreach Sheet
  outreachSheetWebhookUrl: string;
  outreachSheetSecret: string;

  // AI Context
  companyContext: string;
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<SettingsData>({
    apolloApiKey: "",
    anthropicApiKey: "",
    geminiApiKey: "",
    instantlyApiKey: "",
    closeApiKey: "",
    closeWebhookSecret: "",
    apifyApiKey: "",
    tavilyApiKey: "",
    firecrawlApiKey: "",
    jinaApiKey: "",
    dailyDiscoveryLimit: "50",
    icpScoreThreshold: "70",
    enrichmentBatchSize: "10",
    maxSequenceSteps: "5",
    emailDelayDays: "3",
    apifyDiscoveryEnabled: "false",
    apifyDiscoveryActorId: "",
    apifyEnrichmentEnabled: "false",
    apifyEnrichmentActorId: "",
    outreachSheetWebhookUrl: "",
    outreachSheetSecret: "",
    companyContext: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetch("/api/admin/settings")
      .then((res) => res.json())
      .then((data) => {
        if (data && typeof data === "object") {
          setSettings((prev) => ({ ...prev, ...data }));
        }
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, []);

  const handleSave = async () => {
    setSaving(true);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });

      if (!res.ok) {
        toast.error("Failed to save settings.");
        return;
      }

      toast.success("Settings saved successfully.");
    } catch {
      toast.error("An error occurred while saving.");
    } finally {
      setSaving(false);
    }
  };

  const updateSetting = (key: keyof SettingsData, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const toggleShowKey = (key: string) => {
    setShowKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const ApiKeyInput = ({
    id,
    label,
    settingKey,
    placeholder,
  }: {
    id: string;
    label: string;
    settingKey: keyof SettingsData;
    placeholder: string;
  }) => (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-gray-700">
        {label}
      </Label>
      <div className="relative">
        <Input
          id={id}
          type={showKeys[id] ? "text" : "password"}
          value={settings[settingKey]}
          onChange={(e) => updateSetting(settingKey, e.target.value)}
          placeholder={placeholder}
          className="h-9 pr-10 font-mono text-sm"
        />
        <button
          type="button"
          onClick={() => toggleShowKey(id)}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
        >
          {showKeys[id] ? (
            <EyeOff className="h-4 w-4" />
          ) : (
            <Eye className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">System Settings</h1>
          <p className="mt-1 text-sm text-gray-500">
            Configure API integrations and system parameters.
          </p>
        </div>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <Save className="mr-2 h-4 w-4" />
              Save Settings
            </>
          )}
        </Button>
      </div>

      {/* API Keys */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Key className="h-4 w-4 text-gray-500" />
            API Keys
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ApiKeyInput
            id="apollo"
            label="Apollo API Key"
            settingKey="apolloApiKey"
            placeholder="Enter your Apollo API key"
          />
          <ApiKeyInput
            id="anthropic"
            label="Anthropic API Key"
            settingKey="anthropicApiKey"
            placeholder="sk-ant-..."
          />
          <ApiKeyInput
            id="gemini"
            label="Gemini API Key"
            settingKey="geminiApiKey"
            placeholder="AIza... (free at aistudio.google.com — powers Re-Enrich at zero cost)"
          />
          <ApiKeyInput
            id="instantly"
            label="Instantly API Key"
            settingKey="instantlyApiKey"
            placeholder="Enter your Instantly API key"
          />
          <ApiKeyInput
            id="close"
            label="Close CRM API Key"
            settingKey="closeApiKey"
            placeholder="Enter your Close API key"
          />
          <ApiKeyInput
            id="close-webhook-secret"
            label="Close Webhook Secret"
            settingKey="closeWebhookSecret"
            placeholder="Shared secret for /api/webhooks/close"
          />
          <ApiKeyInput
            id="apify"
            label="Apify API Token"
            settingKey="apifyApiKey"
            placeholder="apify_api_..."
          />
          <ApiKeyInput
            id="tavily"
            label="Tavily API Key"
            settingKey="tavilyApiKey"
            placeholder="Enter your Tavily API key"
          />
          <Separator className="my-2" />
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
            Enrichment (Optional)
          </p>
          <ApiKeyInput
            id="firecrawl"
            label="Firecrawl API Key"
            settingKey="firecrawlApiKey"
            placeholder="fc-... (optional — falls back to Jina Reader)"
          />
          <ApiKeyInput
            id="jina"
            label="Jina Reader API Key"
            settingKey="jinaApiKey"
            placeholder="jina_... (optional — free tier works without key)"
          />
        </CardContent>
      </Card>

      {/* System Configuration */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sliders className="h-4 w-4 text-gray-500" />
            System Configuration
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2">
              <Label className="text-gray-700">Daily Discovery Limit</Label>
              <Input
                type="number"
                value={settings.dailyDiscoveryLimit}
                onChange={(e) =>
                  updateSetting("dailyDiscoveryLimit", e.target.value)
                }
                className="h-9"
              />
              <p className="text-xs text-gray-400">
                Max leads to discover per day
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">ICP Score Threshold</Label>
              <Input
                type="number"
                value={settings.icpScoreThreshold}
                onChange={(e) =>
                  updateSetting("icpScoreThreshold", e.target.value)
                }
                className="h-9"
              />
              <p className="text-xs text-gray-400">
                Minimum score to qualify leads
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">Enrichment Batch Size</Label>
              <Input
                type="number"
                value={settings.enrichmentBatchSize}
                onChange={(e) =>
                  updateSetting("enrichmentBatchSize", e.target.value)
                }
                className="h-9"
              />
              <p className="text-xs text-gray-400">
                Leads to enrich per batch run
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">Max Sequence Steps</Label>
              <Input
                type="number"
                value={settings.maxSequenceSteps}
                onChange={(e) =>
                  updateSetting("maxSequenceSteps", e.target.value)
                }
                className="h-9"
              />
              <p className="text-xs text-gray-400">
                Maximum emails per sequence
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">Email Delay (Days)</Label>
              <Input
                type="number"
                value={settings.emailDelayDays}
                onChange={(e) =>
                  updateSetting("emailDelayDays", e.target.value)
                }
                className="h-9"
              />
              <p className="text-xs text-gray-400">
                Default delay between steps
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">Apify Discovery Source</Label>
              <select
                value={settings.apifyDiscoveryEnabled}
                onChange={(e) =>
                  updateSetting("apifyDiscoveryEnabled", e.target.value)
                }
                className="h-9 w-full rounded-md border border-gray-200 bg-surface px-3 text-sm"
              >
                <option value="false">Disabled</option>
                <option value="true">Enabled</option>
              </select>
              <p className="text-xs text-gray-400">
                Use an Apify actor as an additional discovery source
              </p>
            </div>

            <div className="space-y-2 sm:col-span-2">
              <Label className="text-gray-700">Apify Discovery Actor ID</Label>
              <Input
                value={settings.apifyDiscoveryActorId}
                onChange={(e) =>
                  updateSetting("apifyDiscoveryActorId", e.target.value)
                }
                placeholder="actor/one, actor/two"
                className="h-9 font-mono text-sm"
              />
              <p className="text-xs text-gray-400">
                One or more actors (comma/newline separated) used for additional lead candidates
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">Apify Enrichment Source</Label>
              <select
                value={settings.apifyEnrichmentEnabled}
                onChange={(e) =>
                  updateSetting("apifyEnrichmentEnabled", e.target.value)
                }
                className="h-9 w-full rounded-md border border-gray-200 bg-surface px-3 text-sm"
              >
                <option value="false">Disabled</option>
                <option value="true">Enabled</option>
              </select>
              <p className="text-xs text-gray-400">
                Use an Apify actor to add enrichment intelligence
              </p>
            </div>

            <div className="space-y-2 sm:col-span-2">
              <Label className="text-gray-700">Apify Enrichment Actor ID</Label>
              <Input
                value={settings.apifyEnrichmentActorId}
                onChange={(e) =>
                  updateSetting("apifyEnrichmentActorId", e.target.value)
                }
                placeholder="actor/one, actor/two"
                className="h-9 font-mono text-sm"
              />
              <p className="text-xs text-gray-400">
                One or more actors (comma/newline separated) used when Apify enrichment is enabled
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Outreach Sheet */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sliders className="h-4 w-4 text-gray-500" />
            Outreach Sheet
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label className="text-gray-700">Outreach Sheet Webhook URL</Label>
            <Input
              value={settings.outreachSheetWebhookUrl}
              onChange={(e) =>
                updateSetting("outreachSheetWebhookUrl", e.target.value)
              }
              placeholder="https://script.google.com/macros/s/.../exec"
              className="h-9 font-mono text-sm"
            />
            <p className="text-xs text-gray-400">
              Apps Script web-app URL for the cold-calling spreadsheet. The
              Push to Outreach button appends leads to the Prospects tab. Setup
              steps are in ONBOARDING_SETUP.md.
            </p>
          </div>
          <ApiKeyInput
            id="outreach-sheet-secret"
            label="Outreach Sheet Secret"
            settingKey="outreachSheetSecret"
            placeholder="Shared secret configured in the Apps Script"
          />
        </CardContent>
      </Card>

      {/* AI Context */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-gray-500" />
            AI Context
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label className="text-gray-700">
              Company context for AI-powered features
            </Label>
            <Textarea
              value={settings.companyContext}
              onChange={(e) =>
                updateSetting("companyContext", e.target.value)
              }
              placeholder="Describe your company, product, value proposition, target market, and key differentiators. This context is used by AI to generate personalized outreach..."
              rows={8}
              className="font-mono text-sm"
            />
            <p className="text-xs text-gray-400">
              This context is shared with AI when generating sequences,
              enrichment briefs, and suggested responses.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
