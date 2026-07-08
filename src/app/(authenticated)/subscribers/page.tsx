import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DeleteRowButton } from "@/components/shared/delete-row-button";
import { LocalTime } from "@/components/shared/local-time";
import { AtSign, Download, AlertCircle } from "lucide-react";

export const dynamic = "force-dynamic";

interface Subscriber {
  id: string;
  email: string;
  source_path: string | null;
  status: string | null;
  created_at: string;
}

async function loadSubscribers(): Promise<{ items: Subscriber[]; error: string | null }> {
  try {
    const { data, error } = await getSupabase()
      .from("subscribers")
      .select("id,email,source_path,status,created_at")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (error) return { items: [], error: error.message };
    return { items: (data ?? []) as Subscriber[], error: null };
  } catch (e) {
    return { items: [], error: e instanceof Error ? e.message : "Supabase not configured" };
  }
}

export default async function SubscribersPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const { items, error } = await loadSubscribers();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50">
          <AtSign className="h-5 w-5 text-purple-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Subscribers</h1>
          <p className="text-sm text-gray-500">Newsletter signups from elenos.ai</p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {!error && (
            <Badge variant="secondary">{items.length} total</Badge>
          )}
          {!error && items.length > 0 && (
            <a
              href="/api/subscribers/export"
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-surface px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
          )}
        </div>
      </div>

      {error && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="flex items-start gap-3 py-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-sm text-amber-800">
              <p className="font-medium">Couldn&apos;t load subscribers</p>
              <p className="mt-0.5 text-amber-700">{error}</p>
              <p className="mt-1 text-xs text-amber-600">
                Set <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> in the environment.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {!error && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Subscribed</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-10 text-center text-sm text-gray-500">
                      No subscribers yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium text-gray-900">{s.email}</TableCell>
                      <TableCell className="text-gray-500">{s.source_path ?? "—"}</TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            (s.status ?? "active") === "active"
                              ? "bg-green-100 text-green-700 border-green-200 text-[10px]"
                              : "bg-gray-100 text-gray-600 border-gray-200 text-[10px]"
                          }
                        >
                          {s.status ?? "active"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right text-gray-500">
                        <LocalTime iso={s.created_at} dateOnly />
                      </TableCell>
                      <TableCell className="text-right">
                        <DeleteRowButton endpoint={`/api/admin/subscribers/${s.id}`} label="this subscriber" />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
