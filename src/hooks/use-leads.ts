"use client";

import { useState, useEffect, useCallback } from "react";
import type { Lead } from "@prisma/client";
import type { LeadFilters } from "@/types";

interface UseLeadsResult {
  leads: Lead[];
  total: number;
  page: number;
  totalPages: number;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useLeads(filters: LeadFilters = {}): UseLeadsResult {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(filters.page || 1);
  const [totalPages, setTotalPages] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLeads = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filters.status) params.set("status", filters.status);
      if (filters.source) params.set("source", filters.source);
      if (filters.timingScore) params.set("timing", filters.timingScore);
      if (filters.scoreMin) params.set("scoreMin", String(filters.scoreMin));
      if (filters.scoreMax) params.set("scoreMax", String(filters.scoreMax));
      if (filters.assignedToId) params.set("assignedTo", filters.assignedToId);
      if (filters.industry) params.set("industry", filters.industry);
      if (filters.search) params.set("search", filters.search);
      if (filters.page) params.set("page", String(filters.page));
      if (filters.limit) params.set("limit", String(filters.limit));

      const res = await fetch(`/api/leads?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch leads");
      const data = await res.json();
      setLeads(data.leads);
      setTotal(data.total);
      setPage(data.page);
      setTotalPages(data.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  return { leads, total, page, totalPages, isLoading, error, refetch: fetchLeads };
}
