import { GoogleGenAI } from '@google/genai';
import { getConfig, hasActiveAiKey, hasGeminiKey } from '../config';
import { toSafeErrorMessage } from '../security';

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey = '';

/**
 * Shared server-side GoogleGenAI client with required AI Studio User-Agent header.
 */
export function getGeminiClient(): GoogleGenAI {
  const cfg = getConfig();
  if (!hasGeminiKey(cfg)) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to run AI analysis.'
    );
  }
  if (!cachedGeminiClient || cachedGeminiKey !== cfg.geminiApiKey) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey: cfg.geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedGeminiKey = cfg.geminiApiKey;
  }
  return cachedGeminiClient;
}

export async function runWithRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 450
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('502') ||
        msg.includes('timeout') ||
        msg.includes('ECONNRESET') ||
        msg.includes('RESOURCE_EXHAUSTED');
      if (!isRetryable || attempt === maxAttempts) {
        break;
      }
      await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<T>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`)),
        timeoutMs
      );
    }),
  ]);
}

export interface StructuredCompletionParams {
  systemInstruction: string;
  userPrompt: string;
  jsonSchema?: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
}

export interface StructuredCompletionResult {
  rawText: string;
  providerUsed: 'gemini' | 'openai';
  modelUsed: string;
}

/**
 * Call the configured LLM provider (default: Gemini via @google/genai Interactions API;
 * optional alternative: OpenAI REST API). Never returns fake/mock responses on error.
 */
export async function generateStructuredJson(
  params: StructuredCompletionParams
): Promise<StructuredCompletionResult> {
  const cfg = getConfig();
  if (!hasActiveAiKey(cfg)) {
    const varName = cfg.aiProvider === 'openai' ? 'OPENAI_API_KEY' : 'GEMINI_API_KEY';
    throw new Error(
      `${varName} is not configured. Add it in your environment or Settings > Secrets panel before running live AI analysis.`
    );
  }

  if (cfg.aiProvider === 'openai') {
    const rawText = await runWithRetry(async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45000);
      try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.openaiApiKey}`,
          },
          body: JSON.stringify({
            model: cfg.openaiModel,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: params.systemInstruction },
              { role: 'user', content: params.userPrompt },
            ],
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const body = await res.text();
          throw new Error(`OpenAI API error (${res.status}): ${toSafeErrorMessage(body)}`);
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content?.trim() || '';
        if (!content) throw new Error('OpenAI returned an empty response.');
        return content;
      } finally {
        clearTimeout(timeout);
      }
    });

    return { rawText, providerUsed: 'openai', modelUsed: cfg.openaiModel };
  }

  // Default: Gemini via official @google/genai Interactions API (stateless store: false)
  const ai = getGeminiClient();
  const rawText = await runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: cfg.geminiModel,
        system_instruction: params.systemInstruction,
        input: params.userPrompt,
        store: false,
        ...(params.thinkingLevel ? { generation_config: { thinking_level: params.thinkingLevel } } : {}),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          ...(params.jsonSchema ? { schema: params.jsonSchema } : {}),
        },
      }),
      75000,
      'Gemini AI request'
    );
    const text = interaction.output_text?.trim() || '';
    if (!text) {
      throw new Error('Gemini returned an empty response for this request.');
    }
    return text;
  }, 2);

  return { rawText, providerUsed: 'gemini', modelUsed: cfg.geminiModel };
}

/**
 * Safely parse JSON from an LLM response, stripping optional markdown code fences.
 */
export function parseJsonSafely<T>(rawText: string): T {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error('The AI service returned malformed JSON that could not be safely parsed.');
  }
}
