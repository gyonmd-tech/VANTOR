import Anthropic from '@anthropic-ai/sdk';
import { type FetchLike, type LlmProvider, type LlmReply, type LlmRequest, type LlmStop, PROVIDER_TIMEOUT_MS, ProviderError } from './llm.js';

/** Current Claude generation: adaptive thinking on by default, `effort`, refusal fallbacks (ADR-035 §1). */
const CURRENT = /^claude-(opus-5|sonnet-5|haiku-5|fable-5|mythos-5)/;
/** Models whose refusals can be re-run server-side on another model (`fallbacks: "default"`). */
const FALLBACKS = /^claude-(opus-5|sonnet-5-5|fable-5|mythos-5)/;

const STOP: Record<string, LlmStop> = { tool_use: 'tool', max_tokens: 'max', refusal: 'refusal' };

/** Claude through the official SDK. Thinking blocks travel back unchanged inside `raw`. */
export class AnthropicProvider implements LlmProvider {
  readonly kind = 'anthropic' as const;
  private readonly client: Anthropic;

  constructor(
    readonly model: string,
    apiKey: string,
    baseUrl: string | null,
    fetchImpl?: FetchLike,
  ) {
    this.client = new Anthropic({ apiKey, baseURL: baseUrl ?? undefined, maxRetries: 1, timeout: PROVIDER_TIMEOUT_MS, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  }

  async chat(req: LlmRequest): Promise<LlmReply> {
    const messages: Anthropic.Beta.BetaMessageParam[] = req.turns.map((t) => {
      if (t.role === 'user') return { role: 'user', content: t.text };
      if (t.role === 'tool')
        return { role: 'user', content: t.results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.id, content: r.content, is_error: r.isError })) };
      const own = t.raw as Anthropic.Beta.BetaContentBlockParam[] | undefined;
      return {
        role: 'assistant',
        content: own ?? [...(t.text ? [{ type: 'text' as const, text: t.text }] : []), ...t.toolCalls.map((c) => ({ type: 'tool_use' as const, id: c.id, name: c.name, input: c.input }))],
      };
    });
    const current = CURRENT.test(this.model);
    try {
      const res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: req.maxTokens ?? 16000,
        system: req.system,
        messages,
        tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema })),
        ...(current ? { output_config: { effort: 'medium' as const } } : {}),
        ...(FALLBACKS.test(this.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      }, req.timeoutMs ? { timeout: req.timeoutMs, maxRetries: 0 } : undefined);
      const text = res.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      const toolCalls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input }));
      return {
        text,
        toolCalls,
        usage: { inputTokens: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0), outputTokens: res.usage.output_tokens },
        stop: STOP[res.stop_reason ?? ''] ?? 'end',
        raw: res.content,
        model: res.model,
      };
    } catch (e) {
      if (e instanceof Anthropic.APIError) throw new ProviderError(`Claude menolak permintaan (${e.status ?? 'tanpa status'})`, e.status ?? null);
      throw new ProviderError(`Claude tidak bisa dihubungi: ${(e as Error).message}`);
    }
  }
}
