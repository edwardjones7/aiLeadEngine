"use client";

import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Live {
  count: number;
  configured?: boolean;
  error?: string | null;
  recent: { path: string | null; country: string | null }[];
}

/**
 * "Live now" — visitors active in the last ~30s. Server passes the first value
 * as `initial` (no flash); the component then polls /api/analytics/live every
 * 10s. Self-corrects: a visitor stops counting ~30s after they leave.
 */
export function LiveNow({ initial }: { initial: Live }) {
  const [live, setLive] = useState<Live>(initial);

  useEffect(() => {
    let active = true;
    async function tick() {
      try {
        const res = await fetch("/api/analytics/live", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as Live;
        if (active) setLive(data);
      } catch {
        // transient — keep last value
      }
    }
    const id = setInterval(tick, 10000);
    tick();
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const count = live.count ?? 0;
  const isLive = count > 0;

  return (
    <Card className={cn(isLive ? "border-green-200 bg-green-50/40" : undefined)}>
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
        <div className="flex items-center gap-3">
          <span className="relative flex h-3 w-3">
            {isLive && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
            )}
            <span
              className={cn(
                "relative inline-flex h-3 w-3 rounded-full",
                isLive ? "bg-green-500" : "bg-gray-300"
              )}
            />
          </span>
          <div>
            <div className="text-2xl font-bold leading-none text-gray-900">{count.toLocaleString()}</div>
            <div className="text-xs font-medium uppercase tracking-wide text-gray-500">
              live now
            </div>
          </div>
        </div>

        {live.error ? (
          <p className="text-sm text-amber-700">{live.error}</p>
        ) : isLive ? (
          <div className="flex min-w-0 flex-1 flex-wrap gap-2">
            {live.recent.slice(0, 12).map((v, i) => (
              <span
                key={`${v.path}-${i}`}
                className="inline-flex max-w-[260px] items-center gap-1 truncate rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-600"
                title={v.path ?? undefined}
              >
                {v.country && <span className="text-gray-400">{v.country}</span>}
                <span className="truncate">{v.path || "/"}</span>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">No active visitors right now.</p>
        )}
      </CardContent>
    </Card>
  );
}
