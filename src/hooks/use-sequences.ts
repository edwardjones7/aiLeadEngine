"use client";

import { useState, useEffect, useCallback } from "react";
import type { SequenceWithSteps } from "@/types";

interface UseSequencesResult {
  sequences: SequenceWithSteps[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useSequences(filters: { status?: string; leadId?: string } = {}): UseSequencesResult {
  const [sequences, setSequences] = useState<SequenceWithSteps[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSequences = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filters.status) params.set("status", filters.status);
      if (filters.leadId) params.set("leadId", filters.leadId);

      const res = await fetch(`/api/sequences?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch sequences");
      const data = await res.json();
      setSequences(data.sequences || data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setIsLoading(false);
    }
  }, [filters.status, filters.leadId]);

  useEffect(() => {
    fetchSequences();
  }, [fetchSequences]);

  return { sequences, isLoading, error, refetch: fetchSequences };
}
