"use client";

import { useState, useEffect, useCallback } from "react";
import type { DailyMetrics } from "@prisma/client";

interface UseAnalyticsResult {
  metrics: DailyMetrics[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useAnalytics(days: number = 30): UseAnalyticsResult {
  const [metrics, setMetrics] = useState<DailyMetrics[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMetrics = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(endDate.getDate() - Math.max(days - 1, 0));

      const params = new URLSearchParams({
        startDate: startDate.toISOString().split("T")[0],
        endDate: endDate.toISOString().split("T")[0],
      });

      const res = await fetch(`/api/admin/analytics?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch analytics");
      const data = await res.json();
      setMetrics(data.daily || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setIsLoading(false);
    }
  }, [days]);

  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics]);

  return { metrics, isLoading, error, refetch: fetchMetrics };
}
