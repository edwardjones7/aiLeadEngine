"use client";

import { useState, useEffect, useCallback } from "react";

interface Reply {
  id: string;
  leadId: string;
  leadName: string;
  companyName: string;
  replyText: string;
  classification: string;
  sentiment: string;
  urgency: string;
  suggestedResponse: string;
  stepNumber: number;
  repliedAt: string;
}

interface UseRepliesResult {
  replies: Reply[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useReplies(filter: string = "all"): UseRepliesResult {
  const [replies, setReplies] = useState<Reply[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReplies = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filter !== "all") params.set("filter", filter);

      const res = await fetch(`/api/replies?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch replies");
      const data = await res.json();
      setReplies(data.replies || data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setIsLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    fetchReplies();
  }, [fetchReplies]);

  return { replies, isLoading, error, refetch: fetchReplies };
}
