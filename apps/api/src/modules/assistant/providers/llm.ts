import type { AiProvider } from '@vantor/contracts';

/**
 * One interface over every LLM provider (ADR-035 §1). The assistant runs the tool loop itself;
 * a provider only answers one turn: text, tool calls, token usage.
 */
export type LlmToolDef = { name: string; description: string; inputSchema: Record<string, unknown> };
export type LlmToolCall = { id: string; name: string; input: unknown };
export type LlmToolResult = { id: string; content: string; isError: boolean };

export type LlmTurn =
  | { role: 'user'; text: string }
  /** `raw`: the provider's own content for this turn (e.g. Claude thinking blocks), echoed back unchanged. */
  | { role: 'assistant'; text: string; toolCalls: LlmToolCall[]; raw?: unknown }
  | { role: 'tool'; results: LlmToolResult[] };

export type LlmStop = 'end' | 'tool' | 'max' | 'refusal';
export type LlmReply = { text: string; toolCalls: LlmToolCall[]; usage: { inputTokens: number; outputTokens: number }; stop: LlmStop; raw: unknown; model: string };

/** `timeoutMs`: per request (the connection test answers sooner than a real question). */
export type LlmRequest = { system: string; turns: LlmTurn[]; tools: LlmToolDef[]; maxTokens?: number; timeoutMs?: number };

export interface LlmProvider {
  readonly kind: AiProvider;
  readonly model: string;
  chat(req: LlmRequest): Promise<LlmReply>;
}

/** A provider failure the user may see (status kept, never the key or the raw response body). */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export const PROVIDER_TIMEOUT_MS = 60_000;
