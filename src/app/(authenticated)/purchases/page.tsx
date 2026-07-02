import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Mail, Clock, ShoppingCart, AlertCircle, Package } from "lucide-react";

export const dynamic = "force-dynamic";

interface Purchase {
  id: string;
  name: string | null;
  email: string;
  product: string | null;
  amount_cents: number | null;
  currency: string | null;
  delivered_at: string | null;
  created_at: string;
}

function formatAmount(cents: number | null, currency: string | null): string {
  if (cents == null) return "—";
  const amount = (cents / 100).toFixed(2);
  return `${currency ? currency.toUpperCase() : "USD"} ${amount}`;
}

async function loadPurchases(): Promise<{ items: Purchase[]; error: string | null }> {
  try {
    const { data, error } = await getSupabase()
      .from("purchases")
      .select("id,name,email,product,amount_cents,currency,delivered_at,created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) return { items: [], error: error.message };
    return { items: (data ?? []) as Purchase[], error: null };
  } catch (e) {
    return { items: [], error: e instanceof Error ? e.message : "Supabase not configured" };
  }
}

export default async function PurchasesPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const { items, error } = await loadPurchases();
  const revenueCents = items.reduce((sum, p) => sum + (p.amount_cents ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50">
          <ShoppingCart className="h-5 w-5 text-purple-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Purchases</h1>
          <p className="text-sm text-gray-500">Course sales delivered via Stripe checkout</p>
        </div>
        {!error && (
          <div className="ml-auto flex items-center gap-2">
            <Badge variant="secondary">{items.length} total</Badge>
            <Badge variant="secondary">{formatAmount(revenueCents, "usd")} lifetime</Badge>
          </div>
        )}
      </div>

      {error && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="flex items-start gap-3 py-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-sm text-amber-800">
              <p className="font-medium">Couldn&apos;t load purchases</p>
              <p className="mt-0.5 text-amber-700">{error}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {!error && items.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-gray-500">
            No purchases yet.
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {items.map((p) => (
          <Card key={p.id}>
            <CardContent className="space-y-2.5 py-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold text-gray-900">{p.name ?? "—"}</span>
                <a
                  href={`mailto:${p.email}`}
                  className="flex items-center gap-1 text-sm text-blue-600 hover:underline"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {p.email}
                </a>
                {p.product && (
                  <span className="flex items-center gap-1 text-sm text-gray-500">
                    <Package className="h-3.5 w-3.5" />
                    {p.product}
                  </span>
                )}
                <span className="text-sm font-medium text-gray-900">
                  {formatAmount(p.amount_cents, p.currency)}
                </span>
                <Badge
                  variant="outline"
                  className={`ml-auto text-[10px] ${
                    p.delivered_at
                      ? "bg-green-100 text-green-700 border-green-200"
                      : "bg-red-100 text-red-700 border-red-200"
                  }`}
                >
                  {p.delivered_at ? "delivered" : "not delivered"}
                </Badge>
              </div>
              <span className="flex items-center gap-1 text-xs text-gray-400">
                <Clock className="h-3 w-3" />
                {new Date(p.created_at).toLocaleString()}
              </span>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
