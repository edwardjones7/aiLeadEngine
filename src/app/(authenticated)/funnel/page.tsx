import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DeleteRowButton } from "@/components/shared/delete-row-button";
import { LocalTime } from "@/components/shared/local-time";
import { Mail, Clock, Magnet, AlertCircle, Megaphone, Route } from "lucide-react";

export const dynamic = "force-dynamic";

interface FunnelLead {
  id: string;
  name: string;
  email: string;
  source_path: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  status: string | null;
  created_at: string;
}

const STATUS_COLORS: Record<string, string> = {
  emailed: "bg-green-100 text-green-700 border-green-200",
  email_failed: "bg-red-100 text-red-700 border-red-200",
  new: "bg-blue-100 text-blue-700 border-blue-200",
};

async function loadLeads(): Promise<{ items: FunnelLead[]; error: string | null }> {
  try {
    const { data, error } = await getSupabase()
      .from("leads")
      .select("id,name,email,source_path,utm_source,utm_medium,utm_campaign,status,created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) return { items: [], error: error.message };
    return { items: (data ?? []) as FunnelLead[], error: null };
  } catch (e) {
    return { items: [], error: e instanceof Error ? e.message : "Supabase not configured" };
  }
}

export default async function FunnelPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const { items, error } = await loadLeads();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50">
          <Magnet className="h-5 w-5 text-purple-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Funnel Leads</h1>
          <p className="text-sm text-gray-500">Guide unlocks from the /learn funnel on elenos.ai</p>
        </div>
        {!error && (
          <Badge variant="secondary" className="ml-auto">
            {items.length} total
          </Badge>
        )}
      </div>

      {error && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="flex items-start gap-3 py-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-sm text-amber-800">
              <p className="font-medium">Couldn&apos;t load funnel leads</p>
              <p className="mt-0.5 text-amber-700">{error}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {!error && items.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-gray-500">
            No funnel leads yet.
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {items.map((l) => (
          <Card key={l.id}>
            <CardContent className="space-y-2.5 py-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold text-gray-900">{l.name}</span>
                <a
                  href={`mailto:${l.email}`}
                  className="flex items-center gap-1 text-sm text-blue-600 hover:underline"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {l.email}
                </a>
                {(l.utm_source || l.utm_campaign) && (
                  <span className="flex items-center gap-1 text-sm text-gray-500">
                    <Megaphone className="h-3.5 w-3.5" />
                    {[l.utm_source, l.utm_medium, l.utm_campaign].filter(Boolean).join(" / ")}
                  </span>
                )}
                {l.source_path && (
                  <span className="flex items-center gap-1 text-sm text-gray-500">
                    <Route className="h-3.5 w-3.5" />
                    {l.source_path}
                  </span>
                )}
                <Badge
                  variant="outline"
                  className={`ml-auto text-[10px] ${STATUS_COLORS[l.status ?? "new"] ?? STATUS_COLORS.new}`}
                >
                  {l.status ?? "new"}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-xs text-gray-400">
                  <Clock className="h-3 w-3" />
                  <LocalTime iso={l.created_at} />
                </span>
                <DeleteRowButton endpoint={`/api/admin/leads/${l.id}`} label={`lead from ${l.email}`} />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
