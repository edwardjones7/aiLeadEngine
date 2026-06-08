import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";

interface SubscriberRow {
  email: string;
  created_at: string;
  source_path: string | null;
  status: string | null;
}

function escape(v: string | null): string {
  if (v == null) return "";
  if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

function toCsv(rows: SubscriberRow[]): string {
  const header = "email,created_at,source_path,status\n";
  const body = rows
    .map((r) => [escape(r.email), escape(r.created_at), escape(r.source_path), escape(r.status)].join(","))
    .join("\n");
  return header + body + (body ? "\n" : "");
}

export async function GET() {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { data, error } = await getSupabase()
      .from("subscribers")
      .select("email,created_at,source_path,status")
      .order("created_at", { ascending: false });
    if (error) {
      return NextResponse.json({ error: "db", message: error.message }, { status: 500 });
    }
    const csv = toCsv((data ?? []) as SubscriberRow[]);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="elenos-subscribers-${new Date()
          .toISOString()
          .slice(0, 10)}.csv"`,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: "supabase", message: e instanceof Error ? e.message : "not configured" },
      { status: 500 }
    );
  }
}
