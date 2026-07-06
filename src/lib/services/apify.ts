// ============================================================
// Apify Integration Service
// https://docs.apify.com/api/v2
// ============================================================

import { prisma } from "@/lib/prisma";
import { isMaskedApiKeyValue } from "@/lib/services/close-key";
import { trackUsage } from "./cost-tracking";

const APIFY_API_BASE = "https://api.apify.com/v2";
const TERMINAL_RUN_STATUSES = new Set([
  "SUCCEEDED",
  "FAILED",
  "TIMED-OUT",
  "ABORTED",
]);

export function parseApifyAgentIds(value: string | null | undefined): string[] {
  if (!value) return [];

  const seen: Record<string, true> = {};
  const ids: string[] = [];

  for (const part of value.split(/[\n,]+/)) {
    const normalized = part.trim();
    if (!normalized || seen[normalized]) continue;
    seen[normalized] = true;
    ids.push(normalized);
  }

  return ids;
}

interface ApifyListResponse<T> {
  data: {
    total: number;
    offset: number;
    limit: number;
    count: number;
    desc?: boolean;
    items: T[];
  };
}

interface ApifyDataResponse<T> {
  data: T;
}

export interface ApifyAuthResolution {
  apiToken?: string;
  source?: "env" | "settings";
  error?: string;
}

export interface ApifyActor {
  id: string;
  name: string;
  title?: string;
  username?: string;
  description?: string;
  pictureUrl?: string;
  createdAt?: string;
  modifiedAt?: string;
}

export interface ApifyActorTask {
  id: string;
  name: string;
  title?: string;
  username?: string;
  actorId?: string;
  createdAt?: string;
  modifiedAt?: string;
}

export interface ApifyDatasetMeta {
  id: string;
  name?: string | null;
  itemCount?: number;
  cleanItemCount?: number;
  createdAt?: string;
  modifiedAt?: string;
}

export interface ApifyRun {
  id: string;
  actId?: string;
  actorTaskId?: string;
  status:
    | "READY"
    | "RUNNING"
    | "SUCCEEDED"
    | "FAILED"
    | "TIMING-OUT"
    | "TIMED-OUT"
    | "ABORTING"
    | "ABORTED"
    | string;
  statusMessage?: string;
  startedAt?: string;
  finishedAt?: string | null;
  defaultDatasetId?: string | null;
  defaultKeyValueStoreId?: string | null;
  defaultRequestQueueId?: string | null;
  usageTotalUsd?: number;
  stats?: {
    computeUnits?: number;
  };
  chargedEventCounts?: Record<string, number>;
}

export interface RunApifyAgentOptions {
  agentType: "ACTOR" | "TASK";
  agentId: string;
  input?: Record<string, unknown>;
  build?: string;
  memoryMbytes?: number;
  timeoutSecs?: number;
  waitForFinishSecs?: number;
  fetchDatasetItems?: boolean;
  datasetItemsLimit?: number;
  cleanDatasetItems?: boolean;
}

export interface RunApifyAgentResult<TItem = Record<string, unknown>> {
  run: ApifyRun;
  datasetItems: TItem[];
}

interface ApifyRequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
}

function parseApifyCostCents(run: ApifyRun): number {
  const usageUsd =
    typeof run.usageTotalUsd === "number" && Number.isFinite(run.usageTotalUsd)
      ? run.usageTotalUsd
      : 0;
  return Math.max(0, Math.round(usageUsd * 100));
}

function parseApifyComputeUnits(run: ApifyRun): number {
  const computeUnits = run.stats?.computeUnits;
  if (typeof computeUnits !== "number" || !Number.isFinite(computeUnits)) {
    return 0;
  }
  return Math.max(0, computeUnits);
}

function parseApifyChargedEvents(run: ApifyRun): number {
  if (!run.chargedEventCounts || typeof run.chargedEventCounts !== "object") {
    return 0;
  }
  return Object.values(run.chargedEventCounts).reduce((sum, count) => {
    if (typeof count !== "number" || !Number.isFinite(count)) return sum;
    return sum + Math.max(0, Math.round(count));
  }, 0);
}

async function trackApifyRunUsage(run: ApifyRun): Promise<void> {
  const apifyCostCents = parseApifyCostCents(run);
  const apifyComputeUnits = parseApifyComputeUnits(run);
  const apifyChargedEvents = parseApifyChargedEvents(run);

  if (apifyCostCents <= 0 && apifyComputeUnits <= 0 && apifyChargedEvents <= 0) {
    return;
  }

  await trackUsage({
    apifyActorRuns: 1,
    apifyComputeUnits,
    apifyCostCents,
    estimatedCostCents: apifyCostCents,
  });
}

function toQueryString(
  query?: Record<string, string | number | boolean | undefined>
): string {
  if (!query) return "";
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    params.set(key, String(value));
  }

  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

function normalizeErrorText(body: unknown): string {
  if (typeof body === "string") return body;
  if (body && typeof body === "object") {
    const maybeError = body as { error?: { message?: string }; message?: string };
    return maybeError.error?.message || maybeError.message || JSON.stringify(body);
  }
  return "Unknown Apify API error";
}

export class ApifyApiError extends Error {
  constructor(
    message: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "ApifyApiError";
  }
}

export async function resolveApifyApiToken(): Promise<ApifyAuthResolution> {
  const envToken = process.env.APIFY_API_TOKEN?.trim();
  if (envToken && !isMaskedApiKeyValue(envToken)) {
    return { apiToken: envToken, source: "env" };
  }

  const setting = await prisma.systemSetting.findUnique({
    where: { key: "apifyApiKey" },
    select: { value: true },
  });
  const settingToken = setting?.value?.trim();
  if (settingToken && !isMaskedApiKeyValue(settingToken)) {
    return { apiToken: settingToken, source: "settings" };
  }

  if (settingToken && isMaskedApiKeyValue(settingToken)) {
    return {
      error:
        "Apify API token in settings appears masked. Re-enter the full token in Admin > Settings.",
    };
  }

  return {
    error:
      "Apify API token not configured (set APIFY_API_TOKEN or system setting apifyApiKey).",
  };
}

async function apifyRequest<T>(
  path: string,
  options: ApifyRequestOptions = {}
): Promise<T> {
  const tokenResult = await resolveApifyApiToken();
  if (!tokenResult.apiToken) {
    throw new Error(tokenResult.error || "Apify API token not configured.");
  }

  const method = options.method || "GET";
  const url = `${APIFY_API_BASE}${path}${toQueryString(options.query)}`;

  // Never hang forever on a silently dropped connection — a stalled response
  // here wedges the whole discovery pipeline. Long-polls (waitForFinish) get
  // their poll window plus headroom; everything else gets 60s.
  const waitForFinishSecs = Number(options.query?.waitForFinish);
  const timeoutMs =
    (Number.isFinite(waitForFinishSecs) ? waitForFinishSecs : 0) * 1000 + 60_000;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${tokenResult.apiToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new ApifyApiError(
        `Apify API request timed out after ${Math.round(timeoutMs / 1000)}s: ${method} ${path}`,
        408
      );
    }
    throw error;
  }

  if (!response.ok) {
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = await response.text();
    }
    throw new ApifyApiError(
      `Apify API error (${response.status}): ${normalizeErrorText(body)}`,
      response.status
    );
  }

  if (response.status === 204) {
    return {} as T;
  }

  return (await response.json()) as T;
}

export async function listApifyActors(options?: {
  limit?: number;
  offset?: number;
  desc?: boolean;
}): Promise<ApifyActor[]> {
  const response = await apifyRequest<ApifyListResponse<ApifyActor>>("/acts", {
    query: {
      limit: options?.limit ?? 100,
      offset: options?.offset ?? 0,
      desc: options?.desc ?? true,
    },
  });
  return response.data.items || [];
}

export async function listApifyTasks(options?: {
  limit?: number;
  offset?: number;
  desc?: boolean;
}): Promise<ApifyActorTask[]> {
  const response = await apifyRequest<ApifyListResponse<ApifyActorTask>>(
    "/actor-tasks",
    {
      query: {
        limit: options?.limit ?? 100,
        offset: options?.offset ?? 0,
        desc: options?.desc ?? true,
      },
    }
  );
  return response.data.items || [];
}

export async function listApifyDatasets(options?: {
  limit?: number;
  offset?: number;
  desc?: boolean;
}): Promise<ApifyDatasetMeta[]> {
  const response = await apifyRequest<ApifyListResponse<ApifyDatasetMeta>>(
    "/datasets",
    {
      query: {
        limit: options?.limit ?? 50,
        offset: options?.offset ?? 0,
        desc: options?.desc ?? true,
      },
    }
  );
  return response.data.items || [];
}

export async function runApifyActor(
  actorId: string,
  input?: Record<string, unknown>,
  options?: {
    build?: string;
    memoryMbytes?: number;
    timeoutSecs?: number;
    waitForFinishSecs?: number;
  }
): Promise<ApifyRun> {
  const response = await apifyRequest<ApifyDataResponse<ApifyRun>>(
    `/acts/${encodeURIComponent(actorId)}/runs`,
    {
      method: "POST",
      body: input || {},
      query: {
        build: options?.build,
        memory: options?.memoryMbytes,
        timeout: options?.timeoutSecs,
        waitForFinish:
          options?.waitForFinishSecs != null
            ? Math.min(60, Math.max(0, options.waitForFinishSecs))
            : undefined,
      },
    }
  );
  return response.data;
}

export async function runApifyTask(
  taskId: string,
  input?: Record<string, unknown>,
  options?: {
    build?: string;
    memoryMbytes?: number;
    timeoutSecs?: number;
    waitForFinishSecs?: number;
  }
): Promise<ApifyRun> {
  const response = await apifyRequest<ApifyDataResponse<ApifyRun>>(
    `/actor-tasks/${encodeURIComponent(taskId)}/runs`,
    {
      method: "POST",
      body: input || {},
      query: {
        build: options?.build,
        memory: options?.memoryMbytes,
        timeout: options?.timeoutSecs,
        waitForFinish:
          options?.waitForFinishSecs != null
            ? Math.min(60, Math.max(0, options.waitForFinishSecs))
            : undefined,
      },
    }
  );
  return response.data;
}

export async function getApifyRun(
  runId: string,
  options?: { waitForFinishSecs?: number }
): Promise<ApifyRun> {
  const response = await apifyRequest<ApifyDataResponse<ApifyRun>>(
    `/actor-runs/${encodeURIComponent(runId)}`,
    {
      query: {
        waitForFinish:
          options?.waitForFinishSecs != null
            ? Math.min(60, Math.max(0, options.waitForFinishSecs))
            : undefined,
      },
    }
  );
  return response.data;
}

export async function waitForApifyRunToFinish(
  runId: string,
  options?: {
    timeoutMs?: number;
    pollIntervalMs?: number;
    waitForFinishChunkSecs?: number;
  }
): Promise<ApifyRun> {
  const timeoutMs = options?.timeoutMs ?? 5 * 60 * 1000;
  const pollIntervalMs = options?.pollIntervalMs ?? 3000;
  const waitForFinishChunkSecs = Math.min(
    60,
    Math.max(0, options?.waitForFinishChunkSecs ?? 30)
  );
  const startTime = Date.now();

  while (true) {
    const run = await getApifyRun(runId, {
      waitForFinishSecs: waitForFinishChunkSecs,
    });

    if (TERMINAL_RUN_STATUSES.has(run.status)) {
      return run;
    }

    if (Date.now() - startTime > timeoutMs) {
      throw new Error(
        `Timed out waiting for Apify run ${runId} to finish (last status: ${run.status}).`
      );
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
}

export async function getApifyDatasetItems<TItem = Record<string, unknown>>(
  datasetId: string,
  options?: {
    limit?: number;
    offset?: number;
    clean?: boolean;
    fields?: string[];
  }
): Promise<TItem[]> {
  const query: Record<string, string | number | boolean | undefined> = {
    format: "json",
    clean: options?.clean ?? true,
    limit: options?.limit,
    offset: options?.offset,
  };

  if (options?.fields && options.fields.length > 0) {
    query.fields = options.fields.join(",");
  }

  return await apifyRequest<TItem[]>(
    `/datasets/${encodeURIComponent(datasetId)}/items`,
    { query }
  );
}

export async function runApifyAgent<TItem = Record<string, unknown>>(
  options: RunApifyAgentOptions
): Promise<RunApifyAgentResult<TItem>> {
  const run =
    options.agentType === "ACTOR"
      ? await runApifyActor(options.agentId, options.input, {
          build: options.build,
          memoryMbytes: options.memoryMbytes,
          timeoutSecs: options.timeoutSecs,
          waitForFinishSecs: options.waitForFinishSecs,
        })
      : await runApifyTask(options.agentId, options.input, {
          build: options.build,
          memoryMbytes: options.memoryMbytes,
          timeoutSecs: options.timeoutSecs,
          waitForFinishSecs: options.waitForFinishSecs,
        });

  if (!options.fetchDatasetItems) {
    if (TERMINAL_RUN_STATUSES.has(run.status)) {
      // Fire and forget — usage analytics must never stall the caller.
      void trackApifyRunUsage(run).catch(() => {});
    }
    return { run, datasetItems: [] };
  }

  // Google Maps / Ad Library scrapes can legitimately run past 5 minutes —
  // give them 10 before declaring the run stuck.
  const finalRun = TERMINAL_RUN_STATUSES.has(run.status)
    ? run
    : await waitForApifyRunToFinish(run.id, {
        timeoutMs: 10 * 60 * 1000,
      });

  // Fire and forget — usage analytics must never stall the pipeline.
  void trackApifyRunUsage(finalRun).catch(() => {});

  if (finalRun.status !== "SUCCEEDED") {
    throw new Error(
      `Apify run ${finalRun.id} finished with status ${finalRun.status}.`
    );
  }

  if (!finalRun.defaultDatasetId) {
    return { run: finalRun, datasetItems: [] };
  }

  const datasetItems = await getApifyDatasetItems<TItem>(
    finalRun.defaultDatasetId,
    {
      clean: options.cleanDatasetItems ?? true,
      limit: options.datasetItemsLimit ?? 500,
    }
  );

  return {
    run: finalRun,
    datasetItems,
  };
}

export async function getApifyCatalogPreview(options?: {
  limit?: number;
}): Promise<{
  actors: ApifyActor[];
  tasks: ApifyActorTask[];
  datasets: ApifyDatasetMeta[];
}> {
  const limit = Math.max(1, Math.min(100, options?.limit ?? 20));

  const [actors, tasks, datasets] = await Promise.all([
    listApifyActors({ limit }),
    listApifyTasks({ limit }),
    listApifyDatasets({ limit }),
  ]);

  return { actors, tasks, datasets };
}
