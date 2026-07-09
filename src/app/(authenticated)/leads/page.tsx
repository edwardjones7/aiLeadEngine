import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  Users,
  Search,
  Upload,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Download,
  ArrowUpDown,
  Filter,
  SlidersHorizontal,
} from "lucide-react";
import { DiscoverButton } from "@/components/leads/discover-button";
import { LeadsTableClient } from "@/components/leads/leads-table-client";
import { LeadsGridClient } from "@/components/leads/leads-grid-client";
import { BatchFilter } from "@/components/leads/batch-filter";
import { LeadsAdvancedFilters } from "@/components/leads/leads-advanced-filters";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LEAD_STATUSES, LEAD_SOURCES, TIMING_SCORES, DEFAULT_PAGE_SIZE } from "@/lib/constants";
import { OUTREACH_PUSH_ACTIVITY_TYPE } from "@/lib/services/outreach-sheet";
import { Suspense } from "react";

interface LeadsPageProps {
  searchParams: Promise<{
    page?: string;
    status?: string;
    search?: string;
    source?: string;
    timing?: string;
    view?: string;
    batch?: string;
    scoreMin?: string;
    scoreMax?: string;
    sortBy?: string;
    sortOrder?: string;
    exclusion?: string;
  }>;
}

export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const params = await searchParams;
  const page = Math.max(1, parseInt(params.page || "1"));
  const pageSize = DEFAULT_PAGE_SIZE;
  const statusFilter = params.status;
  const searchQuery = params.search;
  const sourceFilter = params.source;
  const timingFilter = params.timing;
  const batchFilter = params.batch;
  const viewMode = params.view || "card";
  const scoreMin = params.scoreMin ? parseFloat(params.scoreMin) : undefined;
  const scoreMax = params.scoreMax ? parseFloat(params.scoreMax) : undefined;
  const sortBy = params.sortBy || "createdAt";
  const sortOrder = params.sortOrder || "desc";

  const selectedBatch = batchFilter
    ? await prisma.batch.findUnique({
        where: { id: batchFilter },
        select: {
          id: true,
          name: true,
          type: true,
          createdAt: true,
          _count: { select: { leads: true } },
        },
      })
    : null;
  const effectiveBatchFilter = selectedBatch ? batchFilter : null;

  const exclusionView = params.exclusion === "WRONG_ICP";

  // Build where clause. Wrong-ICP leads live on their own list — the main
  // view always hides them (they still block re-discovery via dedup).
  const where: Record<string, unknown> = exclusionView
    ? { searchExclusion: "WRONG_ICP" }
    : { OR: [{ searchExclusion: null }, { searchExclusion: "DO_NOT_SEARCH" }] };
  if (statusFilter) where.status = statusFilter;
  if (sourceFilter) where.source = sourceFilter;
  if (timingFilter) where.timingScore = timingFilter;
  if (effectiveBatchFilter) where.batchId = effectiveBatchFilter;
  if (scoreMin !== undefined || scoreMax !== undefined) {
    const scoreFilter: Record<string, number> = {};
    if (scoreMin !== undefined) scoreFilter.gte = scoreMin;
    if (scoreMax !== undefined) scoreFilter.lte = scoreMax;
    where.icpScore = scoreFilter;
  }
  if (searchQuery) {
    where.AND = [
      {
        OR: [
          { firstName: { contains: searchQuery, mode: "insensitive" } },
          { lastName: { contains: searchQuery, mode: "insensitive" } },
          { companyName: { contains: searchQuery, mode: "insensitive" } },
          { email: { contains: searchQuery, mode: "insensitive" } },
          { title: { contains: searchQuery, mode: "insensitive" } },
        ],
      },
    ];
  }

  // Build orderBy
  const orderBy: Record<string, string> =
    sortBy === "icpScore" ? { icpScore: sortOrder } : { createdAt: sortOrder };

  const [leads, totalCount, batches] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { assignedTo: true },
    }),
    prisma.lead.count({ where }),
    prisma.batch.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        type: true,
        createdAt: true,
        _count: { select: { leads: true } },
      },
    }),
  ]);

  const totalPages = Math.ceil(totalCount / pageSize);

  // Which of the visible leads are already on the outreach call sheet
  const outreachPushes = leads.length
    ? await prisma.activity.findMany({
        where: {
          type: OUTREACH_PUSH_ACTIVITY_TYPE,
          leadId: { in: leads.map((l) => l.id) },
        },
        select: { leadId: true },
      })
    : [];
  const outreachPushedIds = new Set(outreachPushes.map((a) => a.leadId));

  const visibleBatches =
    selectedBatch && !batches.some((b) => b.id === selectedBatch.id)
      ? [selectedBatch, ...batches]
      : batches;

  const batchOptions = visibleBatches.map((b) => ({
    id: b.id,
    name: b.name,
    type: b.type,
    leadCount: b._count.leads,
    createdAt: b.createdAt.toISOString(),
  }));

  // Count active filters for badge
  const activeFilterCount = [sourceFilter, timingFilter, scoreMin !== undefined || scoreMax !== undefined ? "score" : null, effectiveBatchFilter].filter(Boolean).length;

  function buildUrl(newParams: Record<string, string>) {
    const p = new URLSearchParams();
    if (params.status) p.set("status", params.status);
    if (params.search) p.set("search", params.search);
    if (params.source) p.set("source", params.source);
    if (params.timing) p.set("timing", params.timing);
    if (params.view) p.set("view", params.view);
    if (effectiveBatchFilter) p.set("batch", effectiveBatchFilter);
    if (params.scoreMin) p.set("scoreMin", params.scoreMin);
    if (params.scoreMax) p.set("scoreMax", params.scoreMax);
    if (params.sortBy) p.set("sortBy", params.sortBy);
    if (params.sortOrder) p.set("sortOrder", params.sortOrder);
    if (params.exclusion) p.set("exclusion", params.exclusion);
    Object.entries(newParams).forEach(([k, v]) => {
      if (v) p.set(k, v);
      else p.delete(k);
    });
    return `/leads?${p.toString()}`;
  }

  // Build export URL with current filters
  function buildExportUrl() {
    const p = new URLSearchParams();
    if (statusFilter) p.set("status", statusFilter);
    if (searchQuery) p.set("search", searchQuery);
    if (sourceFilter) p.set("source", sourceFilter);
    if (timingFilter) p.set("timing", timingFilter);
    if (effectiveBatchFilter) p.set("batchId", effectiveBatchFilter);
    if (scoreMin !== undefined) p.set("scoreMin", String(scoreMin));
    if (scoreMax !== undefined) p.set("scoreMax", String(scoreMax));
    return `/api/leads/export?${p.toString()}`;
  }

  const serializedLeads = leads.map((l) => ({
    id: l.id,
    firstName: l.firstName,
    lastName: l.lastName,
    companyName: l.companyName,
    companyDomain: l.companyDomain,
    title: l.title,
    email: l.email,
    icpScore: l.icpScore,
    timingScore: l.timingScore,
    status: l.status,
    source: l.source,
    batchId: l.batchId,
    closeLeadId: l.closeLeadId,
    closeSyncedAt: l.closeSyncedAt?.toISOString() || null,
    outreachPushed: outreachPushedIds.has(l.id),
    searchExclusion: l.searchExclusion,
    tier: l.tier,
    createdAt: l.createdAt.toISOString(),
  }));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Leads</h1>
          <p className="mt-1 text-sm text-gray-500">
            {totalCount} total lead{totalCount !== 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href={buildExportUrl()} download>
            <Button variant="outline" size="sm">
              <Download className="mr-2 h-4 w-4" />
              Export CSV
            </Button>
          </a>
          <DiscoverButton />
          <Link href="/leads/import">
            <Button>
              <Upload className="mr-2 h-4 w-4" />
              Import Leads
            </Button>
          </Link>
        </div>
      </div>

      {/* Filters */}
      <Card className="border-gray-200 shadow-sm">
        <CardContent className="p-4 space-y-3">
          {/* Row 1: Search + Batch + Sort + View */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <form>
                <Input
                  name="search"
                  placeholder="Search leads by name, company, email..."
                  defaultValue={searchQuery || ""}
                  className="pl-9 h-9"
                />
              </form>
            </div>

            <Suspense fallback={null}>
              <BatchFilter
                batches={batchOptions}
                currentBatchId={effectiveBatchFilter || null}
              />
            </Suspense>

            <Suspense fallback={null}>
              <LeadsAdvancedFilters
                currentSource={sourceFilter || null}
                currentTiming={timingFilter || null}
                currentScoreMin={scoreMin ?? null}
                currentScoreMax={scoreMax ?? null}
                currentSortBy={sortBy}
                currentSortOrder={sortOrder}
                activeFilterCount={activeFilterCount}
              />
            </Suspense>

            <div className="flex items-center gap-1 border-l border-gray-200 pl-3">
              <Link href={buildUrl({ view: "card" })}>
                <Button
                  variant={viewMode === "card" ? "secondary" : "ghost"}
                  size="icon"
                  className="h-8 w-8"
                >
                  <LayoutGrid className="h-4 w-4" />
                </Button>
              </Link>
              <Link href={buildUrl({ view: "table" })}>
                <Button
                  variant={viewMode === "table" ? "secondary" : "ghost"}
                  size="icon"
                  className="h-8 w-8"
                >
                  <List className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Row 2: Status badges */}
          <div className="flex flex-wrap gap-2">
            {["DISCOVERED", "QUALIFIED", "ENRICHED", "SEQUENCED", "DEPLOYED", "REPLIED", "MEETING_BOOKED"].map(
              (status) => {
                const statusDef = LEAD_STATUSES.find((s) => s.value === status);
                const isActive = statusFilter === status;
                return (
                  <Link
                    key={status}
                    href={buildUrl({
                      status: isActive ? "" : status,
                      page: "1",
                    })}
                  >
                    <Badge
                      variant={isActive ? "default" : "outline"}
                      className="cursor-pointer text-xs"
                    >
                      {statusDef?.label || status}
                    </Badge>
                  </Link>
                );
              }
            )}
            <Link href={buildUrl({ exclusion: exclusionView ? "" : "WRONG_ICP", page: "1" })}>
              <Badge
                variant={exclusionView ? "default" : "outline"}
                className={`cursor-pointer text-xs ${
                  exclusionView
                    ? "bg-red-600 hover:bg-red-600"
                    : "border-red-200 text-red-600"
                }`}
              >
                Wrong ICP
              </Badge>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Leads List */}
      {leads.length === 0 ? (
        <Card className="border-gray-200 shadow-sm">
          <CardContent className="flex flex-col items-center py-16">
            <Users className="h-12 w-12 text-gray-300" />
            <h3 className="mt-4 text-lg font-medium text-gray-900">
              No leads found
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {searchQuery || statusFilter || batchFilter
                ? "Try adjusting your filters."
                : "Import leads to get started."}
            </p>
            {!searchQuery && !statusFilter && !batchFilter && (
              <Link href="/leads/import" className="mt-4">
                <Button variant="outline">
                  <Upload className="mr-2 h-4 w-4" />
                  Import Leads
                </Button>
              </Link>
            )}
          </CardContent>
        </Card>
      ) : viewMode === "table" ? (
        <LeadsTableClient leads={serializedLeads} totalCount={totalCount} filterParams={params} />
      ) : (
        <LeadsGridClient leads={serializedLeads} totalCount={totalCount} filterParams={params} />
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">
            Showing {(page - 1) * pageSize + 1} to{" "}
            {Math.min(page * pageSize, totalCount)} of {totalCount}
          </p>
          <div className="flex items-center gap-2">
            {page > 1 && (
              <Link href={buildUrl({ page: String(page - 1) })}>
                <Button variant="outline" size="sm">
                  <ChevronLeft className="mr-1 h-4 w-4" />
                  Previous
                </Button>
              </Link>
            )}
            <span className="text-sm text-gray-500">
              Page {page} of {totalPages}
            </span>
            {page < totalPages && (
              <Link href={buildUrl({ page: String(page + 1) })}>
                <Button variant="outline" size="sm">
                  Next
                  <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
