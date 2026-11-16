import type { AiProvider, AssistantTestResult } from '@vantor/contracts';
import { AnthropicProvider } from './anthropic.provider.js';
import { type FetchLike, type LlmProvider, ProviderError } from './llm.js';
import { OpenAiCompatibleProvider } from './openai-compatible.provider.js';

export type ProviderConfig = { provider: AiProvider; model: string; baseUrl: string | null; apiKey: string | null };

/** Build the configured provider (ADR-035 §1). Throws a readable error when something is missing. */
export function createProvider(c: ProviderConfig, fetchImpl?: FetchLike): LlmProvider {
  if (!c.model) throw new ProviderError('Model belum diisi di Administrasi › Asisten AI');
  if (c.provider === 'anthropic') {
    if (!c.apiKey) throw new ProviderError('API key Claude belum diisi');
    return new AnthropicProvider(c.model, c.apiKey, c.baseUrl, fetchImpl);
  }
  if (!c.baseUrl) throw new ProviderError('Alamat server (base URL) belum diisi');
  return new OpenAiCompatibleProvider(c.model, c.apiKey, c.baseUrl, fetchImpl);
}

/** The test answers within this, well inside the web proxy's limit. */
export const TEST_TIMEOUT_MS = 25_000;

/** Connection test: one small request that asks the model to call a tool (does it support tools?). */
export async function testProvider(p: LlmProvider): Promise<AssistantTestResult> {
  const t0 = Date.now();
  try {
    const r = await p.chat({
      system: 'Kamu sedang diuji koneksinya. Ikuti instruksi pengguna dengan singkat.',
      turns: [{ role: 'user', text: 'Panggil alat cek_jam satu kali.' }],
      tools: [{ name: 'cek_jam', description: 'Mengembalikan jam sekarang.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }],
      maxTokens: 512,
      timeoutMs: TEST_TIMEOUT_MS,
    });
    const tools = r.toolCalls.some((c) => c.name === 'cek_jam');
    return { ok: true, ms: Date.now() - t0, tools, message: tools ? `Tersambung ke ${r.model}; model bisa memakai alat.` : `Tersambung ke ${r.model}, tetapi model tidak memanggil alat — jawaban berbasis data bisa kurang andal.` };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, tools: false, message: e instanceof ProviderError ? e.message : 'Gagal menguji koneksi' };
  }
}
