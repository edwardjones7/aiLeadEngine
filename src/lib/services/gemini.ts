// ============================================================
// Google Gemini Service (free tier)
// https://ai.google.dev/api/generate-content
// ============================================================
// Used as the zero-cost model for manual re-enrichment. The free
// Google AI Studio tier covers Gemini 2.5 Flash with a generous daily
// quota — get a key at https://aistudio.google.com and paste it under
// Admin > Settings > Gemini API Key (or set GEMINI_API_KEY).

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export const DEFAULT_GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-2.5-flash";

const MAX_RETRIES = 3;

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  error?: { message?: string };
}

/**
 * Single-turn Gemini call returning the response text. `jsonMode` asks the
 * model for a raw JSON body (no markdown fences) — use it when the caller
 * will JSON.parse the result.
 */
export async function callGemini(
  apiKey: string,
  systemPrompt: string,
  userMessage: string,
  options?: { model?: string; maxOutputTokens?: number; jsonMode?: boolean }
): Promise<string> {
  const model = options?.model || DEFAULT_GEMINI_MODEL;
  const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`;

  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: "user", parts: [{ text: userMessage }] }],
    generationConfig: {
      // 2.5 models spend "thinking" tokens from the same budget — keep it
      // roomy so long enrichment JSON doesn't get truncated.
      maxOutputTokens: options?.maxOutputTokens ?? 8192,
      ...(options?.jsonMode ? { responseMimeType: "application/json" } : {}),
    },
  });

  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body,
      signal: AbortSignal.timeout(90_000),
    });

    if (response.ok) {
      const result = (await response.json()) as GeminiResponse;
      const text = (result.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || "")
        .join("");
      if (!text) {
        throw new Error(
          `Gemini returned no text (finishReason: ${result.candidates?.[0]?.finishReason || "unknown"})`
        );
      }
      return text;
    }

    // Free-tier rate limits (429) and transient overload (503) — back off.
    if ((response.status === 429 || response.status >= 500) && attempt < MAX_RETRIES) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(2000 * 2 ** attempt, 15_000);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    const errorText = await response.text().catch(() => "");
    throw new Error(`Gemini API error (${response.status}): ${errorText.slice(0, 300)}`);
  }
}
