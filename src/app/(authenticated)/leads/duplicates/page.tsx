"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Users,
  Merge,
  Loader2,
  AlertTriangle,
  Mail,
  Building2,
  Briefcase,
  ArrowLeft,
  Check,
  RefreshCw,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface DuplicateLead {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  companyName: string;
  title: string | null;
  status: string;
  icpScore: number | null;
  createdAt: string;
}

interface DuplicateGroup {
  key: string;
  matchType: "email" | "name_company" | "domain_title";
  leads: DuplicateLead[];
}

const matchTypeLabels: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  email: {
    label: "Same Email",
    icon: <Mail className="h-3.5 w-3.5" />,
    color: "bg-blue-50 text-blue-700",
  },
  name_company: {
    label: "Same Name + Company",
    icon: <Building2 className="h-3.5 w-3.5" />,
    color: "bg-amber-50 text-amber-700",
  },
  domain_title: {
    label: "Same Domain + Title",
    icon: <Briefcase className="h-3.5 w-3.5" />,
    color: "bg-purple-50 text-purple-700",
  },
};

export default function DuplicatesPage() {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [merging, setMerging] = useState<string | null>(null);
  const [selectedKeep, setSelectedKeep] = useState<Record<string, string>>({});
  const [mergedKeys, setMergedKeys] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const fetchDuplicates = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/leads/duplicates");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setGroups(data.groups || []);
      // Auto-select the lead with highest ICP score as keep
      const initial: Record<string, string> = {};
      (data.groups || []).forEach((group: DuplicateGroup) => {
        const best = group.leads.reduce((a, b) =>
          (b.icpScore || 0) > (a.icpScore || 0) ? b : a
        );
        initial[group.key] = best.id;
      });
      setSelectedKeep(initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load duplicates");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDuplicates();
  }, []);

  const handleMerge = async (group: DuplicateGroup) => {
    const keepId = selectedKeep[group.key];
    if (!keepId) return;

    const mergeIds = group.leads.filter((l) => l.id !== keepId).map((l) => l.id);
    setMerging(group.key);
    try {
      const res = await fetch("/api/leads/duplicates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepId, mergeIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setMergedKeys((prev) => new Set([...prev, group.key]));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Merge failed");
    } finally {
      setMerging(null);
    }
  };

  const activeGroups = groups.filter((g) => !mergedKeys.has(g.key));
  const totalDuplicates = activeGroups.reduce((sum, g) => sum + g.leads.length - 1, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/leads">
            <Button variant="ghost" size="icon" className="h-8 w-8">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Duplicate Leads</h1>
            <p className="mt-1 text-sm text-gray-500">
              {loading
                ? "Scanning for duplicates..."
                : `${activeGroups.length} groups with ${totalDuplicates} duplicate leads`}
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={fetchDuplicates} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Rescan
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="mr-2 inline h-4 w-4" />
          {error}
        </div>
      )}

      {loading ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
            <p className="mt-4 text-sm text-gray-500">Scanning leads for duplicates...</p>
          </CardContent>
        </Card>
      ) : activeGroups.length === 0 ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-16">
            <Check className="h-12 w-12 text-green-400" />
            <h3 className="mt-4 text-lg font-medium text-gray-900">
              No duplicates found
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              Your lead database is clean!
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {activeGroups.map((group) => {
            const matchInfo = matchTypeLabels[group.matchType] || matchTypeLabels.email;
            const keepId = selectedKeep[group.key];

            return (
              <Card key={group.key} className="border-gray-200 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Badge className={`${matchInfo.color} border-0 text-xs`}>
                        {matchInfo.icon}
                        <span className="ml-1">{matchInfo.label}</span>
                      </Badge>
                      <span className="text-xs text-gray-400">
                        {group.leads.length} leads
                      </span>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => handleMerge(group)}
                      disabled={merging === group.key || !keepId}
                      className="bg-indigo-600 hover:bg-indigo-700"
                    >
                      {merging === group.key ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Merge className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Merge ({group.leads.length - 1} into 1)
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="space-y-2">
                    {group.leads.map((lead) => {
                      const isKeep = keepId === lead.id;
                      return (
                        <div
                          key={lead.id}
                          className={`flex items-center gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
                            isKeep
                              ? "border-indigo-300 bg-indigo-50/50"
                              : "border-gray-200 hover:border-gray-300"
                          }`}
                          onClick={() =>
                            setSelectedKeep((prev) => ({
                              ...prev,
                              [group.key]: lead.id,
                            }))
                          }
                        >
                          <div
                            className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                              isKeep
                                ? "border-indigo-600 bg-indigo-600"
                                : "border-gray-300"
                            }`}
                          >
                            {isKeep && (
                              <Check className="h-3 w-3 text-white" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-gray-900">
                                {lead.firstName} {lead.lastName}
                              </span>
                              {isKeep && (
                                <Badge variant="secondary" className="text-[10px]">
                                  Keep
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-3 mt-0.5 text-xs text-gray-500">
                              <span>{lead.companyName}</span>
                              {lead.email && <span>{lead.email}</span>}
                              {lead.title && <span>{lead.title}</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 text-xs">
                            <Badge variant="outline" className="text-[10px]">
                              {lead.status}
                            </Badge>
                            {lead.icpScore != null && (
                              <span className="rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-700">
                                {Math.round(lead.icpScore)}
                              </span>
                            )}
                            <span className="text-gray-400">
                              {new Date(lead.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
