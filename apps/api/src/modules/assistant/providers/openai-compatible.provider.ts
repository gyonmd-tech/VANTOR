import { type FetchLike, type LlmProvider, type LlmReply, type LlmRequest, type LlmStop, type LlmToolCall, PROVIDER_TIMEOUT_MS, ProviderError } from './llm.js';

type OaMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };
type OaResponse = {
  model?: string;
  choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

const STOP: Record<string, LlmStop> = { tool_calls: 'tool', length: 'max', content_filter: 'refusal' };

/**
 * Any provider speaking the OpenAI-compatible chat completions API (free cloud tiers, Ollama &
 * other local servers, gateways) — ADR-035 §1. `baseUrl` ends with the API root, e.g. …/v1.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly kind = 'openai_compatible' as const;

  static retryDelayMs = 1500;

  constructor(
    readonly model: string,
    private readonly apiKey: string | null,
    private readonly baseUrl: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  /** The provider's own error text, short and with the key masked (AI-R06) — helps the Admin. */
  private async providerMessage(res: Response): Promise<string> {
    const raw = await res.text().catch(() => '');
    let msg = '';
    try {
      const j = JSON.parse(raw) as { error?: { message?: string } | string; message?: string } | { error?: { message?: string } }[];
      const first = Array.isArray(j) ? j[0] : j;
      msg = typeof first?.error === 'string' ? first.error : (first?.error?.message ?? (first as { message?: string })?.message ?? '');
    } catch {
      return '';
    }
    if (this.apiKey) msg = msg.split(this.apiKey).join('•••');
    msg = msg.replace(/\s+/g, ' ').trim().slice(0, 200);
    return msg ? ` — ${msg}` : '';
  }

  async chat(req: LlmRequest): Promise<LlmReply> {
    const messages: OaMessage[] = [{ role: 'system', content: req.system }];
    for (const t of req.turns) {
      if (t.role === 'user') messages.push({ role: 'user', content: t.text });
      else if (t.role === 'tool') for (const r of t.results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.isError ? `ERROR: ${r.content}` : r.content });
      else {
        // The provider's own message is sent back with its extra fields: Gemini requires each
        // tool call's `extra_content.google.thought_signature` on the next turn (400 without it).
        const raw = (t.raw && typeof t.raw === 'object' ? t.raw : {}) as { tool_calls?: Record<string, unknown>[] } & Record<string, unknown>;
        messages.push({
          ...raw,
          role: 'assistant',
          content: t.text || null,
          ...(t.toolCalls.length
            ? { tool_calls: t.toolCalls.map((c, i) => ({ ...(raw.tool_calls?.[i] ?? {}), id: c.id, type: 'function' as const, function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) }
            : {}),
        } as OaMessage);
      }
    }
    const deadline = AbortSignal.timeout(req.timeoutMs ?? PROVIDER_TIMEOUT_MS);
    const send = () =>
      this.fetchImpl(`${this.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
        body: JSON.stringify({
          model: this.model,
          messages,
          max_tokens: req.maxTokens ?? 4096,
          ...(req.tools.length ? { tools: req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })), tool_choice: 'auto' } : {}),
        }),
        signal: deadline,
      });
    let res: Response;
    try {
      res = await send();
      // A busy provider (overloaded 503, 500/502) often answers the second time.
      if (res.status === 500 || res.status === 502 || res.status === 503) {
        await new Promise((r) => setTimeout(r, OpenAiCompatibleProvider.retryDelayMs));
        res = await send();
      }
    } catch (e) {
      throw new ProviderError(`Layanan AI tidak bisa dihubungi: ${(e as Error).name === 'TimeoutError' || (e as Error).name === 'AbortError' ? 'waktu habis' : (e as Error).message}`);
    }
    if (!res.ok) {
      const hint =
        res.status === 401 || res.status === 403
          ? 'API key ditolak'
          : res.status === 429
            ? 'kuota/batas layanan habis'
            : res.status === 404
              ? 'model atau alamat tidak ditemukan'
              : res.status === 503
                ? 'layanan/model sedang sibuk — coba lagi nanti atau pilih model lain'
                : 'galat layanan';
      throw new ProviderError(`Layanan AI menolak permintaan (${res.status}: ${hint})${await this.providerMessage(res)}`, res.status);
    }
    // A web page (e.g. the provider's dashboard URL pasted as base URL) answers 200 with HTML:
    // that is not a connection to a chat API.
    const body = (await res.json().catch(() => null)) as OaResponse | null;
    const choice = body?.choices?.[0];
    if (!choice) throw new ProviderError('Alamat server tidak menjawab seperti API kompatibel OpenAI — periksa base URL (alamat API, bukan halaman web penyedia)');
    const toolCalls: LlmToolCall[] = (choice?.message?.tool_calls ?? []).map((c, i) => {
      let input: unknown = {};
      try {
        input = c.function?.arguments ? JSON.parse(c.function.arguments) : {};
      } catch {
        input = { _invalid: c.function?.arguments ?? '' }; // the loop reports it back as a tool error
      }
      return { id: c.id ?? `call_${i}`, name: c.function?.name ?? '', input };
    });
    return {
      text: (choice?.message?.content ?? '').trim(),
      toolCalls,
      usage: { inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 },
      stop: toolCalls.length ? 'tool' : (STOP[choice?.finish_reason ?? ''] ?? 'end'),
      raw: choice.message ?? null, // echoed back on the next turn (thought signatures, see above)
      model: body.model ?? this.model,
    };
  }
}
