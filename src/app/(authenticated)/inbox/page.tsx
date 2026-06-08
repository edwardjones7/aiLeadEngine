import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DeleteRowButton } from "@/components/shared/delete-row-button";
import { Mail, Building2, Tag, Clock, Inbox as InboxIcon, AlertCircle } from "lucide-react";

export const dynamic = "force-dynamic";

interface Contact {
  id: string;
  name: string;
  email: string;
  company: string | null;
  project_type: string | null;
  message: string;
  source_path: string | null;
  status: string | null;
  created_at: string;
}

const STATUS_COLORS: Record<string, string> = {
  new: "bg-blue-100 text-blue-700 border-blue-200",
  replied: "bg-green-100 text-green-700 border-green-200",
  archived: "bg-gray-100 text-gray-600 border-gray-200",
};

async function loadContacts(): Promise<{ items: Contact[]; error: string | null }> {
  try {
    const { data, error } = await getSupabase()
      .from("contacts")
      .select("id,name,email,company,project_type,message,source_path,status,created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) return { items: [], error: error.message };
    return { items: (data ?? []) as Contact[], error: null };
  } catch (e) {
    return { items: [], error: e instanceof Error ? e.message : "Supabase not configured" };
  }
}

export default async function InboxPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const { items, error } = await loadContacts();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50">
          <InboxIcon className="h-5 w-5 text-purple-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Inbox</h1>
          <p className="text-sm text-gray-500">Contact form submissions from elenos.ai</p>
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
              <p className="font-medium">Couldn&apos;t load contacts</p>
              <p className="mt-0.5 text-amber-700">{error}</p>
              <p className="mt-1 text-xs text-amber-600">
                Set <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> in the environment.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {!error && items.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-gray-500">
            No contact submissions yet.
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {items.map((c) => (
          <Card key={c.id}>
            <CardContent className="space-y-2.5 py-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold text-gray-900">{c.name}</span>
                <a
                  href={`mailto:${c.email}`}
                  className="flex items-center gap-1 text-sm text-blue-600 hover:underline"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {c.email}
                </a>
                {c.company && (
                  <span className="flex items-center gap-1 text-sm text-gray-500">
                    <Building2 className="h-3.5 w-3.5" />
                    {c.company}
                  </span>
                )}
                {c.project_type && (
                  <span className="flex items-center gap-1 text-sm text-gray-500">
                    <Tag className="h-3.5 w-3.5" />
                    {c.project_type}
                  </span>
                )}
                <Badge
                  variant="outline"
                  className={`ml-auto text-[10px] ${STATUS_COLORS[c.status ?? "new"] ?? STATUS_COLORS.new}`}
                >
                  {c.status ?? "new"}
                </Badge>
                <DeleteRowButton endpoint={`/api/admin/contacts/${c.id}`} label="this contact submission" />
              </div>
              <p className="whitespace-pre-wrap text-sm text-gray-700">{c.message}</p>
              <div className="flex items-center gap-3 text-xs text-gray-400">
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {new Date(c.created_at).toLocaleString()}
                </span>
                {c.source_path && <span>· {c.source_path}</span>}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
