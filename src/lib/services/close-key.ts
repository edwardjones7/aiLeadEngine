import { prisma } from "@/lib/prisma";

export interface CloseApiKeyResolution {
  apiKey: string | null;
  source: "env" | "db" | null;
  error: string | null;
}

export interface CloseApiKeyCandidate {
  apiKey: string;
  source: "env" | "db";
}

export function isMaskedApiKeyValue(value: string | null | undefined): boolean {
  const trimmed = value?.trim();
  return !!trimmed && /^\*{3,}/.test(trimmed);
}

export async function listCloseApiKeyCandidates(): Promise<CloseApiKeyCandidate[]> {
  const candidates: CloseApiKeyCandidate[] = [];

  const setting = await prisma.systemSetting.findUnique({
    where: { key: "closeApiKey" },
    select: { value: true },
  });
  const dbApiKey = setting?.value?.trim();
  if (dbApiKey && !isMaskedApiKeyValue(dbApiKey)) {
    candidates.push({ apiKey: dbApiKey, source: "db" });
  }

  const envApiKey = process.env.CLOSE_API_KEY?.trim();
  if (envApiKey && !isMaskedApiKeyValue(envApiKey)) {
    const duplicate = candidates.some((c) => c.apiKey === envApiKey);
    if (!duplicate) {
      candidates.push({ apiKey: envApiKey, source: "env" });
    }
  }

  return candidates;
}

export async function resolveCloseApiKey(): Promise<CloseApiKeyResolution> {
  const candidates = await listCloseApiKeyCandidates();
  if (candidates.length > 0) {
    return {
      apiKey: candidates[0].apiKey,
      source: candidates[0].source,
      error: null,
    };
  }

  const setting = await prisma.systemSetting.findUnique({
    where: { key: "closeApiKey" },
    select: { value: true },
  });
  const dbApiKey = setting?.value?.trim();
  const envApiKey = process.env.CLOSE_API_KEY?.trim();

  if (dbApiKey && isMaskedApiKeyValue(dbApiKey)) {
    return {
      apiKey: null,
      source: null,
      error: "Close API key in settings appears masked. Re-enter the full key in Admin > Settings.",
    };
  }

  if (envApiKey && isMaskedApiKeyValue(envApiKey)) {
    return {
      apiKey: null,
      source: null,
      error: "CLOSE_API_KEY environment variable appears masked. Set the full key in env or Admin > Settings.",
    };
  }

  return {
    apiKey: null,
    source: null,
    error: "Close API key not configured (set CLOSE_API_KEY or system setting closeApiKey)",
  };
}
