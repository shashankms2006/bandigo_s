export class AiError extends Error {
  status: number;
  code: 'missing_key' | 'quota_exceeded' | 'rate_limited' | 'provider_error' | 'timeout';

  constructor(
    message: string,
    code: AiError['code'],
    status = 502
  ) {
    super(message);
    this.name = 'AiError';
    this.code = code;
    this.status = status;
  }
}

const DEFAULT_TEXT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_IMAGE_MODEL = 'gemini-3.1-flash-image';
const REQUEST_TIMEOUT_MS = 22_000;
const MAX_RETRIES = 2;

function getGeminiApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new AiError(
      'AI features are not configured yet.',
      'missing_key',
      503
    );
  }
  return key;
}

export function getTextModelId(): string {
  return process.env.GEMINI_TEXT_MODEL?.trim() || DEFAULT_TEXT_MODEL;
}

export function getImageModelId(): string {
  return process.env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchGeminiWithRetry(
  modelId: string,
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const apiKey = getGeminiApiKey();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelId
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  let lastError: unknown;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timer);

      const json = (await response.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;

      if (response.ok && json) {
        return json;
      }

      const apiError = json?.error as { status?: string; message?: string } | undefined;
      const errMsg = String(apiError?.message || `HTTP ${response.status}`);
      const lower = errMsg.toLowerCase();

      if (
        response.status === 402 ||
        response.status === 403 ||
        lower.includes('billing') ||
        lower.includes('paid') ||
        lower.includes('not available in your country') ||
        lower.includes('permission')
      ) {
        const msg = lower.includes('free tier is not available')
          ? 'Gemini API free tier is unavailable on this Google Cloud project. Create a free-tier key in Google AI Studio on a new project or enable billing.'
          : 'This AI capability is not enabled on the current Gemini plan.';
        throw new AiError(msg, 'quota_exceeded', 402);
      }

      if (response.status === 429 || lower.includes('quota') || lower.includes('resource_exhausted')) {
        if (attempt < MAX_RETRIES) {
          await sleep(600 * 2 ** attempt);
          continue;
        }
        throw new AiError(
          'AI quota reached for now. Please try again later.',
          'rate_limited',
          429
        );
      }

      if (response.status >= 500 && attempt < MAX_RETRIES) {
        await sleep(500 * 2 ** attempt);
        continue;
      }

      console.error('[Gemini] Provider error:', {
        modelId,
        status: response.status,
        detail: errMsg.slice(0, 200),
      });
      throw new AiError('AI request could not be completed. Please try again.', 'provider_error', 502);
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof AiError) {
        throw err;
      }
      lastError = err;
      if (err instanceof Error && err.name === 'AbortError') {
        if (attempt < MAX_RETRIES) {
          await sleep(400 * 2 ** attempt);
          continue;
        }
        throw new AiError('AI request timed out. Please try again.', 'timeout', 504);
      }
      if (attempt < MAX_RETRIES) {
        await sleep(400 * 2 ** attempt);
        continue;
      }
    }
  }

  console.error('[Gemini] Failed after retries:', {
    message: lastError instanceof Error ? lastError.message : 'Unknown error',
  });
  throw new AiError('AI service is temporarily unavailable.', 'provider_error', 502);
}

export async function generateText(params: {
  systemInstruction?: string;
  userPrompt: string;
  temperature?: number;
  jsonMode?: boolean;
}): Promise<string> {
  const modelId = getTextModelId();

  const payload: Record<string, unknown> = {
    contents: [
      {
        role: 'user',
        parts: [{ text: params.userPrompt }],
      },
    ],
    generationConfig: {
      temperature: params.temperature ?? 0.3,
      ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  if (params.systemInstruction) {
    payload.systemInstruction = {
      parts: [{ text: params.systemInstruction }],
    };
  }

  const data = await fetchGeminiWithRetry(modelId, payload);
  const candidates = Array.isArray(data.candidates) ? data.candidates : [];
  const first = candidates[0] as
    | { content?: { parts?: Array<{ text?: string }> } }
    | undefined;
  const text = first?.content?.parts?.map((p) => p.text || '').join('').trim();

  if (!text) {
    throw new AiError('AI returned an empty response. Please try again.', 'provider_error', 502);
  }

  return text;
}

export async function generateTextFromImage(params: {
  systemInstruction?: string;
  userPrompt: string;
  imageBase64: string;
  mimeType: string;
  temperature?: number;
  jsonMode?: boolean;
}): Promise<string> {
  const modelId = getTextModelId();

  const payload: Record<string, unknown> = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: params.userPrompt },
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.imageBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: params.temperature ?? 0.2,
      ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  if (params.systemInstruction) {
    payload.systemInstruction = {
      parts: [{ text: params.systemInstruction }],
    };
  }

  const data = await fetchGeminiWithRetry(modelId, payload);
  const candidates = Array.isArray(data.candidates) ? data.candidates : [];
  const first = candidates[0] as
    | { content?: { parts?: Array<{ text?: string }> } }
    | undefined;
  const text = first?.content?.parts?.map((p) => p.text || '').join('').trim();

  if (!text) {
    throw new AiError('AI returned an empty response. Please try again.', 'provider_error', 502);
  }

  return text;
}

export async function generateDishImageBytes(prompt: string): Promise<{
  bytes: Buffer;
  mimeType: string;
}> {
  const modelId = getImageModelId();

  const payload: Record<string, unknown> = {
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
    },
  };

  const data = await fetchGeminiWithRetry(modelId, payload);
  const candidates = Array.isArray(data.candidates) ? data.candidates : [];
  const first = candidates[0] as
    | {
        content?: {
          parts?: Array<{
            inlineData?: { data?: string; mimeType?: string };
            inline_data?: { data?: string; mime_type?: string };
          }>;
        };
      }
    | undefined;

  const parts = first?.content?.parts ?? [];
  for (const part of parts) {
    const inline = part.inlineData || part.inline_data;
    const b64 = inline?.data;
    if (b64) {
      const mimeType =
        (part.inlineData?.mimeType || part.inline_data?.mime_type) ?? 'image/png';
      return {
        bytes: Buffer.from(b64, 'base64'),
        mimeType,
      };
    }
  }

  throw new AiError(
    'Image generation needs a paid Gemini plan. Upload a photo instead.',
    'quota_exceeded',
    402
  );
}
