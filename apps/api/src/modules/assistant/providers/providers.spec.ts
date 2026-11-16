import { describe, expect, it } from 'vitest';
import { AnthropicProvider } from './anthropic.provider.js';
import { type FetchLike, ProviderError } from './llm.js';
import { OpenAiCompatibleProvider } from './openai-compatible.provider.js';
import { createProvider, testProvider } from './provider-factory.js';

type Seen = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
/** A fake HTTP endpoint: records the request, answers with `reply`. */
function fake(reply: unknown, status = 200): { fetch: FetchLike; seen: Seen[] } {
  const seen: Seen[] = [];
  const f: FetchLike = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => (headers[k] = v));
    seen.push({ url: req.url, headers, body: JSON.parse(await req.text()) });
    return new Response(JSON.stringify(reply), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetch: f, seen };
}
const TOOL = { name: 'ringkasan_penjualan', description: 'Omzet per periode.', inputSchema: { type: 'object', properties: { periode: { type: 'string' } }, required: ['periode'], additionalProperties: false } };

describe('adaptor Claude (SDK resmi)', () => {
  const claudeReply = {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text: 'Saya cek dulu.' },
      { type: 'tool_use', id: 'tu_1', name: 'ringkasan_penjualan', input: { periode: '7d' } },
    ],
    stop_reason: 'tool_use',
    stop_sequence: null,
    usage: { input_tokens: 1200, output_tokens: 80, cache_read_input_tokens: 300, cache_creation_input_tokens: 0 },
  };

  it('mengirim model, alat, effort, dan fallback; membaca tool_use & token', async () => {
    const f = fake(claudeReply);
    const p = new AnthropicProvider('claude-opus-5-5', 'sk-ant-rahasia', null, f.fetch);
    const r = await p.chat({ system: 'sistem', turns: [{ role: 'user', text: 'Omzet minggu ini?' }], tools: [TOOL] });
    expect(f.seen[0]!.url).toMatch(/\/v1\/messages/);
    expect(f.seen[0]!.headers['x-api-key'] ?? f.seen[0]!.headers.authorization).toContain('sk-ant-rahasia'); // the SDK chooses the header
    expect(f.seen[0]!.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(f.seen[0]!.body).toMatchObject({ model: 'claude-opus-5-5', system: 'sistem', output_config: { effort: 'medium' }, fallbacks: 'default', tools: [{ name: 'ringkasan_penjualan', input_schema: TOOL.inputSchema }] });
    expect(f.seen[0]!.body).not.toHaveProperty('thinking'); // Opus 5.5: thinking is always on — never send it
    expect(r).toMatchObject({ text: 'Saya cek dulu.', stop: 'tool', toolCalls: [{ id: 'tu_1', name: 'ringkasan_penjualan', input: { periode: '7d' } }], usage: { inputTokens: 1500, outputTokens: 80 } });
  });

  it('giliran asisten dikirim kembali apa adanya (blok thinking ikut), hasil alat sebagai tool_result', async () => {
    const f = fake({ ...claudeReply, content: [{ type: 'text', text: 'Omzet Rp 1,2 M.' }], stop_reason: 'end_turn' });
    const p = new AnthropicProvider('claude-opus-5-5', 'k', null, f.fetch);
    const first = await new AnthropicProvider('claude-opus-5-5', 'k', null, fake(claudeReply).fetch).chat({ system: 's', turns: [{ role: 'user', text: 'q' }], tools: [TOOL] });
    await p.chat({
      system: 's',
      turns: [{ role: 'user', text: 'q' }, { role: 'assistant', text: first.text, toolCalls: first.toolCalls, raw: first.raw }, { role: 'tool', results: [{ id: 'tu_1', content: '{"omzet":1200000000}', isError: false }] }],
      tools: [TOOL],
    });
    const msgs = f.seen[0]!.body.messages as { role: string; content: { type: string }[] }[];
    expect(msgs[1]!.content.map((b) => b.type)).toEqual(['thinking', 'text', 'tool_use']);
    expect(msgs[2]).toMatchObject({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_1', is_error: false }] });
  });

  it('model lama tanpa effort/fallback; galat API → ProviderError tanpa key', async () => {
    const f = fake({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
    const p = new AnthropicProvider('claude-sonnet-4-6', 'sk-ant-rahasia', null, f.fetch);
    const err = await p.chat({ system: 's', turns: [{ role: 'user', text: 'q' }], tools: [] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).status).toBe(401);
    expect((err as Error).message).not.toContain('rahasia');
    expect(f.seen[0]!.body).not.toHaveProperty('output_config');
    expect(f.seen[0]!.body).not.toHaveProperty('fallbacks');
  });
});

describe('adaptor kompatibel OpenAI (layanan gratis / lokal)', () => {
  const reply = {
    model: 'model-gratis-8b',
    choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'ringkasan_penjualan', arguments: '{"periode":"7d"}' } }] }, finish_reason: 'tool_calls' }],
    usage: { prompt_tokens: 900, completion_tokens: 40 },
  };

  it('bentuk permintaan chat/completions + tools; membaca tool_calls', async () => {
    const f = fake(reply);
    const p = new OpenAiCompatibleProvider('model-gratis-8b', 'kunci-gratis', 'https://api.contoh.test/v1/', f.fetch);
    const r = await p.chat({
      system: 'sistem',
      turns: [{ role: 'user', text: 'Omzet?' }, { role: 'assistant', text: '', toolCalls: [{ id: 'c0', name: 'ringkasan_penjualan', input: { periode: '1d' } }] }, { role: 'tool', results: [{ id: 'c0', content: 'gagal', isError: true }] }],
      tools: [TOOL],
    });
    expect(f.seen[0]!.url).toBe('https://api.contoh.test/v1/chat/completions');
    expect(f.seen[0]!.headers.authorization).toBe('Bearer kunci-gratis');
    expect(f.seen[0]!.body).toMatchObject({
      model: 'model-gratis-8b',
      tool_choice: 'auto',
      tools: [{ type: 'function', function: { name: 'ringkasan_penjualan', parameters: TOOL.inputSchema } }],
      messages: [
        { role: 'system', content: 'sistem' },
        { role: 'user', content: 'Omzet?' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'c0', type: 'function', function: { name: 'ringkasan_penjualan', arguments: '{"periode":"1d"}' } }] },
        { role: 'tool', tool_call_id: 'c0', content: 'ERROR: gagal' },
      ],
    });
    expect(r).toMatchObject({ stop: 'tool', toolCalls: [{ id: 'c1', input: { periode: '7d' } }], usage: { inputTokens: 900, outputTokens: 40 }, model: 'model-gratis-8b' });
  });

  it('Gemini: thought_signature pemanggilan alat dikirim kembali pada giliran berikutnya', async () => {
    const sig = { google: { thought_signature: 'sig-abc' } };
    const first = await new OpenAiCompatibleProvider('gemini', 'k', 'https://x/v1', fake({ ...reply, choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'g1', type: 'function', function: { name: 'ringkasan_penjualan', arguments: '{"periode":"30d"}' }, extra_content: sig }] }, finish_reason: 'tool_calls' }] }).fetch).chat({ system: 's', turns: [{ role: 'user', text: 'q' }], tools: [TOOL] });
    const f = fake(reply);
    await new OpenAiCompatibleProvider('gemini', 'k', 'https://x/v1', f.fetch).chat({
      system: 's',
      turns: [{ role: 'user', text: 'q' }, { role: 'assistant', text: first.text, toolCalls: first.toolCalls, raw: first.raw }, { role: 'tool', results: [{ id: 'g1', content: '{}', isError: false }] }],
      tools: [TOOL],
    });
    const msgs = f.seen[0]!.body.messages as { role: string; tool_calls?: { id: string; extra_content?: unknown }[] }[];
    expect(msgs[2]).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'g1', extra_content: sig }] });
  });

  it('argumen rusak tidak menjatuhkan loop; tanpa key → tanpa header Authorization', async () => {
    const f = fake({ ...reply, choices: [{ message: { tool_calls: [{ id: 'c1', function: { name: 'x', arguments: '{rusak' } }] }, finish_reason: 'tool_calls' }] });
    const r = await new OpenAiCompatibleProvider('m', null, 'http://localhost:11434/v1', f.fetch).chat({ system: 's', turns: [{ role: 'user', text: 'q' }], tools: [TOOL] });
    expect(r.toolCalls[0]!.input).toEqual({ _invalid: '{rusak' });
    expect(f.seen[0]!.headers.authorization).toBeUndefined();
  });

  it('503 sibuk: dicoba sekali lagi; tetap gagal → pesan penyedia ikut, key disamarkan', async () => {
    OpenAiCompatibleProvider.retryDelayMs = 0;
    let n = 0;
    const flaky: FetchLike = async () =>
      ++n === 1 ? new Response(JSON.stringify({ error: { message: 'The model is overloaded.' } }), { status: 503 }) : new Response(JSON.stringify(reply), { status: 200 });
    expect((await new OpenAiCompatibleProvider('m', 'k', 'https://x/v1', flaky).chat({ system: 's', turns: [{ role: 'user', text: 'q' }], tools: [] })).stop).toBe('tool');
    expect(n).toBe(2);
    const busy: FetchLike = async () => new Response(JSON.stringify([{ error: { message: 'Overloaded for key kunci-gratis' } }]), { status: 503 });
    const err = await new OpenAiCompatibleProvider('m', 'kunci-gratis', 'https://x/v1', busy).chat({ system: 's', turns: [{ role: 'user', text: 'q' }], tools: [] }).catch((e: unknown) => e);
    expect((err as Error).message).toMatch(/503: layanan\/model sedang sibuk.*Overloaded for key •••/);
    expect((err as Error).message).not.toContain('kunci-gratis');
  });

  it('kuota habis (429) → pesan jelas tanpa key', async () => {
    const f = fake({ error: { message: 'rate limit for key kunci-gratis' } }, 429);
    const err = await new OpenAiCompatibleProvider('m', 'kunci-gratis', 'https://api.contoh.test/v1', f.fetch).chat({ system: 's', turns: [{ role: 'user', text: 'q' }], tools: [] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as Error).message).toContain('kuota');
    expect((err as Error).message).not.toContain('kunci-gratis');
  });
});

describe('pabrik penyedia & uji koneksi', () => {
  it('isian yang kurang → pesan yang bisa dipahami', () => {
    expect(() => createProvider({ provider: 'openai_compatible', model: '', baseUrl: 'http://x/v1', apiKey: null })).toThrow(/Model belum diisi/);
    expect(() => createProvider({ provider: 'openai_compatible', model: 'm', baseUrl: null, apiKey: null })).toThrow(/base URL/);
    expect(() => createProvider({ provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: null, apiKey: null })).toThrow(/API key Claude/);
  });

  it('uji koneksi: tersambung + bisa memakai alat / tidak', async () => {
    const withTool = fake({ model: 'm', choices: [{ message: { tool_calls: [{ id: 'c', function: { name: 'cek_jam', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] });
    expect(await testProvider(new OpenAiCompatibleProvider('m', null, 'http://x/v1', withTool.fetch))).toMatchObject({ ok: true, tools: true });
    const noTool = fake({ model: 'm', choices: [{ message: { content: 'jam 10' }, finish_reason: 'stop' }] });
    expect(await testProvider(new OpenAiCompatibleProvider('m', null, 'http://x/v1', noTool.fetch))).toMatchObject({ ok: true, tools: false });
    const down = fake({}, 500);
    expect(await testProvider(new OpenAiCompatibleProvider('m', null, 'http://x/v1', down.fetch))).toMatchObject({ ok: false });
    // A web page that answers 200 (dashboard URL pasted as base URL) is not "connected".
    const page: FetchLike = async () => new Response('<!doctype html><title>API keys</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    expect(await testProvider(new OpenAiCompatibleProvider('m', 'k', 'https://aistudio.example/api-keys', page))).toMatchObject({ ok: false, message: expect.stringContaining('base URL') });
  });
});
