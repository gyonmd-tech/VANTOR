import { z } from 'zod';

/**
 * Asisten AI (M9b, ADR-035): provider-agnostic settings, the ask/answer shapes, quota and logs.
 * Answers carry tables and sources built from tool results — never invented by the model (A7).
 */

export const AI_PROVIDERS = ['anthropic', 'openai_compatible'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
export const AI_CURRENCIES = ['USD', 'IDR'] as const;
export type AiCurrency = (typeof AI_CURRENCIES)[number];

const decimal = z.string().regex(/^\d+(\.\d{1,6})?$/, 'Angka desimal, mis. 4 atau 0.10');

export const aiSettingsSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(AI_PROVIDERS),
  /** Required for openai_compatible (…/v1); optional for anthropic (default endpoint). */
  baseUrl: z.url().max(300).nullable(),
  model: z.string().trim().min(1).max(120),
  /** Write-only: send to replace the stored key; never returned (AI-R06). */
  apiKey: z.string().trim().min(1).max(400).optional(),
  clearKey: z.boolean().optional(),
  /** Price per 1 million tokens; 0 for a free model. */
  priceIn: decimal,
  priceOut: decimal,
  currency: z.enum(AI_CURRENCIES),
  /** Rupiah per US dollar, to show every cost in Rp. */
  usdRate: z.number().positive().max(1_000_000),
  perUserDaily: z.number().int().min(1).max(10_000),
  /** Company-wide per day: a budget in Rp when the model costs money, else a number of questions. */
  companyDailyBudget: decimal,
  companyDailyQuestions: z.number().int().min(1).max(1_000_000),
});
export type AiSettingsInput = z.input<typeof aiSettingsSchema>;
export type AiSettingsDto = Omit<z.infer<typeof aiSettingsSchema>, 'apiKey' | 'clearKey'> & {
  keySet: boolean;
  /** The provider runs on this machine (no data leaves it). */
  isLocal: boolean;
  updatedAt: string | null;
};

/** Ready-made rows for the settings page (prices per 1M tokens, USD; 2026-11). */
export const AI_MODEL_PRESETS: { label: string; provider: AiProvider; model: string; priceIn: string; priceOut: string; currency: AiCurrency }[] = [
  { label: 'Claude Opus 5.5', provider: 'anthropic', model: 'claude-opus-5-5', priceIn: '4', priceOut: '20', currency: 'USD' },
  { label: 'Claude Sonnet 5.5', provider: 'anthropic', model: 'claude-sonnet-5-5', priceIn: '2', priceOut: '10', currency: 'USD' },
  { label: 'Claude Haiku 5.5', provider: 'anthropic', model: 'claude-haiku-5-5', priceIn: '0.10', priceOut: '0.50', currency: 'USD' },
  { label: 'Model gratis / lokal (kompatibel OpenAI)', provider: 'openai_compatible', model: '', priceIn: '0', priceOut: '0', currency: 'USD' },
];

export const DEFAULT_AI_SETTINGS: Omit<AiSettingsDto, 'updatedAt'> = {
  enabled: false,
  provider: 'openai_compatible',
  baseUrl: null,
  model: '',
  keySet: false,
  isLocal: false,
  priceIn: '0',
  priceOut: '0',
  currency: 'USD',
  usdRate: 16300,
  perUserDaily: 50,
  companyDailyBudget: '200000',
  companyDailyQuestions: 1000,
};

/** True when the base URL points at this machine (Ollama & co.) — no warning about third parties. */
export function isLocalUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
  } catch {
    return false;
  }
}

/** Cost of one call in Rupiah from token usage and the configured prices. */
export function aiCostIdr(usage: { inputTokens: number; outputTokens: number }, s: Pick<AiSettingsDto, 'priceIn' | 'priceOut' | 'currency' | 'usdRate'>): number {
  const raw = (usage.inputTokens / 1e6) * Number(s.priceIn) + (usage.outputTokens / 1e6) * Number(s.priceOut);
  return Math.round((s.currency === 'USD' ? raw * s.usdRate : raw) * 100) / 100;
}

// ── Ask & answer ────────────────────────────────────────────────────────────

export const ASK_MAX_CHARS = 1000;
export const askSchema = z.object({
  conversationId: z.uuid().optional(),
  question: z.string().trim().min(1).max(ASK_MAX_CHARS),
});
export type AskInput = z.input<typeof askSchema>;

export type AssistantTable = { title: string; columns: string[]; rows: (string | number | null)[][] };
export type AssistantSource = { label: string; path: string | null; dataAt: string | null };
export type AssistantFeedback = 'up' | 'down' | null;

export type AssistantMessageDto = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  tables: AssistantTable[];
  sources: AssistantSource[];
  feedback: AssistantFeedback;
  createdAt: string;
};
export type AssistantConversationDto = { id: string; title: string; updatedAt: string; messages: AssistantMessageDto[] };
export type AssistantConversationSummary = { id: string; title: string; updatedAt: string };

/** Streamed by POST /assistant/ask (SSE `data:` lines). */
export type AssistantStreamEvent =
  | { type: 'conversation'; id: string; title: string }
  | { type: 'step'; tool: string; label: string }
  | { type: 'answer'; message: AssistantMessageDto }
  | { type: 'error'; code: AssistantErrorCode; message: string };

export type AssistantErrorCode = 'DISABLED' | 'NOT_CONFIGURED' | 'QUOTA_USER' | 'QUOTA_COMPANY' | 'PROVIDER' | 'TOO_MANY_STEPS';

export const feedbackSchema = z.object({ value: z.enum(['up', 'down']).nullable() });

export type AssistantQuotaDto = { enabled: boolean; usedToday: number; limitToday: number; examples: string[] };

// ── Admin: usage & logs ─────────────────────────────────────────────────────

export type AssistantUsageDay = { date: string; questions: number; inputTokens: number; outputTokens: number; costIdr: number; up: number; down: number };
export type AssistantUsageDto = {
  days: AssistantUsageDay[];
  byUser: { userId: string; name: string; questions: number; costIdr: number }[];
  /** Estimated monthly cost of the last 30 days' tokens on each preset model. */
  compare: { label: string; model: string; monthlyIdr: number }[];
};
export type AssistantLogRow = { conversationId: string; messageId: string; user: string; question: string; at: string; provider: string; model: string; tools: string[]; costIdr: number; durationMs: number; feedback: AssistantFeedback };
export const assistantLogQuerySchema = z.object({
  userId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  feedback: z.enum(['down']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});
export type AssistantLogDetailDto = { conversation: AssistantConversationDto; user: string; steps: { messageId: string; tool: string; input: unknown; summary: string; ok: boolean }[] };

export type AssistantTestResult = { ok: boolean; ms: number; tools: boolean; message: string };
