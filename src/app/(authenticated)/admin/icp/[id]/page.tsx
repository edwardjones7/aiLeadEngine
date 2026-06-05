"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  Save,
  Loader2,
  Plus,
  X,
  Target,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";

interface IcpData {
  name: string;
  isActive: boolean;
  targetTitles: string[];
  targetSeniority: string[];
  companySizeMin: number | null;
  companySizeMax: number | null;
  targetIndustries: string[];
  targetLocations: string[];
  richDescription: string;
  painPoints: string;
  buyingTriggers: string;
  disqualifiers: string;
  scoreThreshold: number;
}

type TagField = "targetTitles" | "targetSeniority" | "targetIndustries" | "targetLocations";

// ============================================================
// TagInput — extracted outside the page component to avoid
// recreating on every render (which causes input focus loss)
// ============================================================

function TagInput({
  field,
  label,
  placeholder,
  tags,
  inputValue,
  onInputChange,
  onAdd,
  onRemove,
}: {
  field: TagField;
  label: string;
  placeholder: string;
  tags: string[];
  inputValue: string;
  onInputChange: (field: TagField, value: string) => void;
  onAdd: (field: TagField) => void;
  onRemove: (field: TagField, index: number) => void;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-gray-700">{label}</Label>
      <div className="flex gap-2">
        <Input
          placeholder={placeholder}
          value={inputValue}
          onChange={(e) => onInputChange(field, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onAdd(field);
            }
          }}
          className="h-9"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onAdd(field)}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {tags.map((item, i) => (
          <Badge key={i} variant="secondary" className="gap-1 text-xs pr-1">
            {item}
            <button
              type="button"
              onClick={() => onRemove(field, i)}
              className="ml-0.5 rounded-full p-0.5 hover:bg-gray-300"
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// Page Component
// ============================================================

export default function IcpEditorPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const isNew = id === "new";

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<IcpData>({
    name: "",
    isActive: true,
    targetTitles: [],
    targetSeniority: [],
    companySizeMin: null,
    companySizeMax: null,
    targetIndustries: [],
    targetLocations: [],
    richDescription: "",
    painPoints: "",
    buyingTriggers: "",
    disqualifiers: "",
    scoreThreshold: 70,
  });
  const [tagInputs, setTagInputs] = useState<Record<TagField, string>>({
    targetTitles: "",
    targetSeniority: "",
    targetIndustries: "",
    targetLocations: "",
  });

  useEffect(() => {
    if (!isNew) {
      fetch(`/api/admin/icp/${id}`)
        .then((res) => res.json())
        .then((icp) => {
          setData({
            name: icp.name || "",
            isActive: icp.isActive ?? true,
            targetTitles: safeParseArray(icp.targetTitles),
            targetSeniority: safeParseArray(icp.targetSeniority),
            companySizeMin: icp.companySizeMin,
            companySizeMax: icp.companySizeMax,
            targetIndustries: safeParseArray(icp.targetIndustries),
            targetLocations: safeParseArray(icp.targetLocations),
            richDescription: icp.richDescription || "",
            painPoints: icp.painPoints || "",
            buyingTriggers: icp.buyingTriggers || "",
            disqualifiers: icp.disqualifiers || "",
            scoreThreshold: icp.scoreThreshold ?? 70,
          });
          setLoading(false);
        })
        .catch(() => {
          toast.error("Failed to load ICP definition.");
          setLoading(false);
        });
    }
  }, [id, isNew]);

  const safeParseArray = (value: unknown): string[] => {
    if (Array.isArray(value)) return value;
    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  };

  const handleTagInputChange = useCallback((field: TagField, value: string) => {
    setTagInputs((prev) => ({ ...prev, [field]: value }));
  }, []);

  const addTag = useCallback((field: TagField) => {
    setTagInputs((prev) => {
      const value = prev[field]?.trim();
      if (!value) return prev;

      setData((prevData) => {
        if ((prevData[field] as string[]).includes(value)) return prevData;
        return {
          ...prevData,
          [field]: [...(prevData[field] as string[]), value],
        };
      });

      return { ...prev, [field]: "" };
    });
  }, []);

  const removeTag = useCallback((field: TagField, index: number) => {
    setData((prev) => ({
      ...prev,
      [field]: (prev[field] as string[]).filter((_, i) => i !== index),
    }));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data.name.trim()) {
      toast.error("Please enter a name for the ICP definition.");
      return;
    }

    setSaving(true);

    try {
      const url = isNew ? "/api/admin/icp" : `/api/admin/icp/${id}`;
      const method = isNew ? "POST" : "PUT";

      // Send arrays directly — the API expects arrays, not JSON strings
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        const err = await res.json();
        // Show specific validation errors if available
        if (err.details?.fieldErrors) {
          const fieldErrors = err.details.fieldErrors;
          const messages = Object.entries(fieldErrors)
            .map(([field, msgs]) => `${field}: ${(msgs as string[]).join(", ")}`)
            .join("\n");
          toast.error(messages || err.error || "Validation failed.");
        } else {
          toast.error(err.error || "Failed to save ICP definition.");
        }
        return;
      }

      toast.success(isNew ? "ICP definition created!" : "ICP definition updated!");
      router.push("/admin/icp");
      router.refresh();
    } catch {
      toast.error("An error occurred. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link
        href="/admin/icp"
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to ICP Definitions
      </Link>

      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">
          {isNew ? "Create ICP Definition" : "Edit ICP Definition"}
        </h1>
        <div className="flex items-center gap-3">
          <Label htmlFor="active-toggle" className="text-sm text-gray-500">
            Active
          </Label>
          <Switch
            id="active-toggle"
            checked={data.isActive}
            onCheckedChange={(checked) =>
              setData((prev) => ({ ...prev, isActive: checked }))
            }
          />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Basic Info */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Basic Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="text-gray-700">Name</Label>
              <Input
                value={data.name}
                onChange={(e) =>
                  setData((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="e.g., Mid-Market SaaS CTOs"
                className="h-9"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">Rich Description</Label>
              <Textarea
                value={data.richDescription}
                onChange={(e) =>
                  setData((prev) => ({
                    ...prev,
                    richDescription: e.target.value,
                  }))
                }
                placeholder="Detailed description of this ICP for AI context..."
                rows={4}
              />
            </div>
          </CardContent>
        </Card>

        {/* Targeting */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Target Criteria</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <TagInput
              field="targetTitles"
              label="Target Titles"
              placeholder="Add a title (e.g., CTO, VP of Engineering)"
              tags={data.targetTitles}
              inputValue={tagInputs.targetTitles}
              onInputChange={handleTagInputChange}
              onAdd={addTag}
              onRemove={removeTag}
            />

            <TagInput
              field="targetSeniority"
              label="Target Seniority"
              placeholder="Add seniority level (e.g., C-Suite, VP)"
              tags={data.targetSeniority}
              inputValue={tagInputs.targetSeniority}
              onInputChange={handleTagInputChange}
              onAdd={addTag}
              onRemove={removeTag}
            />

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-gray-700">Company Size Min</Label>
                <Input
                  type="number"
                  value={data.companySizeMin || ""}
                  onChange={(e) =>
                    setData((prev) => ({
                      ...prev,
                      companySizeMin: e.target.value
                        ? parseInt(e.target.value)
                        : null,
                    }))
                  }
                  placeholder="e.g., 50"
                  className="h-9"
                />
              </div>
              <div className="space-y-2">
                <Label className="text-gray-700">Company Size Max</Label>
                <Input
                  type="number"
                  value={data.companySizeMax || ""}
                  onChange={(e) =>
                    setData((prev) => ({
                      ...prev,
                      companySizeMax: e.target.value
                        ? parseInt(e.target.value)
                        : null,
                    }))
                  }
                  placeholder="e.g., 500"
                  className="h-9"
                />
              </div>
            </div>

            <TagInput
              field="targetIndustries"
              label="Target Industries"
              placeholder="Add an industry (e.g., SaaS, FinTech)"
              tags={data.targetIndustries}
              inputValue={tagInputs.targetIndustries}
              onInputChange={handleTagInputChange}
              onAdd={addTag}
              onRemove={removeTag}
            />

            <TagInput
              field="targetLocations"
              label="Target Locations"
              placeholder="Add a location (e.g., United States, Europe)"
              tags={data.targetLocations}
              inputValue={tagInputs.targetLocations}
              onInputChange={handleTagInputChange}
              onAdd={addTag}
              onRemove={removeTag}
            />
          </CardContent>
        </Card>

        {/* Messaging Context */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Messaging Context</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="text-gray-700">Pain Points</Label>
              <Textarea
                value={data.painPoints}
                onChange={(e) =>
                  setData((prev) => ({
                    ...prev,
                    painPoints: e.target.value,
                  }))
                }
                placeholder="What pain points does this ICP typically experience?"
                rows={3}
              />
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">Buying Triggers</Label>
              <Textarea
                value={data.buyingTriggers}
                onChange={(e) =>
                  setData((prev) => ({
                    ...prev,
                    buyingTriggers: e.target.value,
                  }))
                }
                placeholder="What events or signals indicate buying readiness?"
                rows={3}
              />
            </div>

            <div className="space-y-2">
              <Label className="text-gray-700">Disqualifiers</Label>
              <Textarea
                value={data.disqualifiers}
                onChange={(e) =>
                  setData((prev) => ({
                    ...prev,
                    disqualifiers: e.target.value,
                  }))
                }
                placeholder="What characteristics disqualify a lead from this ICP?"
                rows={3}
              />
            </div>
          </CardContent>
        </Card>

        {/* Score Threshold */}
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Target className="h-4 w-4 text-gray-500" />
              Score Threshold
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-gray-700">
                  Minimum score to qualify
                </Label>
                <span className="text-lg font-bold text-gray-900">
                  {data.scoreThreshold}
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={data.scoreThreshold}
                onChange={(e) =>
                  setData((prev) => ({
                    ...prev,
                    scoreThreshold: parseInt(e.target.value),
                  }))
                }
                className="w-full accent-blue-600"
              />
              <div className="flex justify-between text-xs text-gray-400">
                <span>0 (Accept all)</span>
                <span>50</span>
                <span>100 (Very strict)</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Actions */}
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/admin/icp")}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="mr-2 h-4 w-4" />
                {isNew ? "Create ICP" : "Save Changes"}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
