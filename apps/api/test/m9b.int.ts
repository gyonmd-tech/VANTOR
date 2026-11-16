/** M9b (ADR-035): the Asisten AI tool loop with a scripted provider — permissions, branches, limits, log. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AssistantStreamEvent } from '@vantor/contracts';
import { uuidv7 } from '@vantor/domain-kit';
import { ADMIN_PASSWORD, VIEWER, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { seal } from '../src/platform/crypto/secret-box.js';
import { AssistantService, LLM_FACTORY, MAX_ROUNDS, type LlmFactory } from '../src/modules/assistant/application/assistant.service.js';
import type { LlmProvider, LlmReply, LlmRequest } from '../src/modules/assistant/providers/llm.js';
import type { ProviderConfig } from '../src/modules/assistant/providers/provider-factory.js';
import { NIL_BATCH } from '../src/modules/inventory/domain/stock.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
let svc: AssistantService;
const RUN = `A${Date.now().toString(36).toUpperCase().slice(-5)}`;
const KEY = 'kunci-tiruan-sangat-rahasia';
const ids = { mine: '', other: '', whMine: '', whOther: '', product: '' };

// ── A scripted provider: each chat() answers with the next reply and records what it was sent ──
type Seen = { tools: string[]; turns: number; system: string; body: string };
let script: ((req: LlmRequest) => Partial<LlmReply>)[] = [];
let seen: Seen[] = [];
let configs: ProviderConfig[] = [];
const fakeFactory: LlmFactory = (c) => {
  configs.push(c);
  const p: LlmProvider = {
    kind: c.provider,
    model: c.model,
    chat: async (req) => {
      seen.push({ tools: req.tools.map((t) => t.name), turns: req.turns.length, system: req.system, body: JSON.stringify(req) });
      const next = script.shift();
      if (!next) throw new Error('script exhausted');
      return { text: '', toolCalls: [], usage: { inputTokens: 1000, outputTokens: 500 }, stop: 'end', raw: null, model: c.model, ...next(req) };
    },
  };
  return p;
};
const call = (name: string, input: unknown) => () => ({ toolCalls: [{ id: `c${Math.random()}`, name, input }], stop: 'tool' as const });
const say = (text: string) => () => ({ text });

async function actorOf(username: string): Promise<Actor> {
  const u = await prisma.user.findUniqueOrThrow({ where: { username }, include: { roles: { include: { role: { include: { permissions: true } } } }, branches: true } });
  return {
    userId: u.id,
    companyId: u.companyId,
    username: u.username,
    fullName: u.fullName,
    roles: u.roles.map((r) => r.role.code),
    roleIds: u.roles.map((r) => r.role.id),
    permissions: new Set(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permissionKey))),
    branchIds: u.branches.map((b) => b.branchId),
    sessionId: 'test',
    requestId: uuidv7(),
    ip: null,
  };
}

async function ask(a: Actor, question: string, conversationId?: string): Promise<AssistantStreamEvent[]> {
  const events: AssistantStreamEvent[] = [];
  await svc.ask(a, { question, conversationId }, (e) => events.push(e));
  return events;
}

async function settings(over: Record<string, unknown> = {}) {
  const data = {
    enabled: true,
    provider: 'openai_compatible',
    baseUrl: 'https://ai.contoh.test/v1',
    model: 'model-tiruan',
    apiKeyEnc: seal(KEY, process.env.AI_SETTINGS_KEY!),
    priceIn: 1,
    priceOut: 2,
    currency: 'USD',
    usdRate: 16000,
    perUserDaily: 500,
    companyDailyBudget: 1_000_000,
    companyDailyQuestions: 100_000,
    ...over,
  };
  await prisma.aiSettings.upsert({ where: { companyId: seeded.companyId }, create: { companyId: seeded.companyId, ...data }, update: data });
}

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp((b) => b.overrideProvider(LLM_FACTORY).useValue(fakeFactory)));
  svc = app.get(AssistantService);
  await dropTestStock();
  const admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const post = (url: string, body: object) => admin.agent.post(url).set('x-csrf-token', admin.csrf).send(body).expect(201);
  ids.mine = (await post('/api/v1/branches', { code: `AM${RUN}`, name: `Cabang AM${RUN}`, kind: 'WAREHOUSE' })).body.id;
  ids.other = (await post('/api/v1/branches', { code: `AX${RUN}`, name: `Cabang AX${RUN}`, kind: 'WAREHOUSE' })).body.id;
  await prisma.userBranchAccess.createMany({ data: [{ userId: seeded.adminId, branchId: ids.mine }, { userId: seeded.adminId, branchId: ids.other }], skipDuplicates: true });
  const admin2 = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const post2 = (url: string, body: object) => admin2.agent.post(url).set('x-csrf-token', admin2.csrf).send(body).expect(201);
  ids.whMine = (await post2('/api/v1/warehouses', { branchId: ids.mine, code: `WM${RUN}`, name: 'Gudang Saya' })).body.id;
  ids.whOther = (await post2('/api/v1/warehouses', { branchId: ids.other, code: `WX${RUN}`, name: 'Gudang Lain' })).body.id;
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.product = (await post2('/api/v1/products', { code: `AI-${RUN}`, name: `Teh Uji ${RUN}`, categoryId, baseUom: 'PCS' })).body.id;
  for (const [wh, qty] of [
    [ids.whMine, 7],
    [ids.whOther, 99],
  ] as const) {
    const loc = (await post2(`/api/v1/warehouses/${wh}/locations`, { code: 'A-01', name: 'Rak A', type: 'STORAGE' })).body.id as string;
    // Balance and its movement together, so the stock invariant (saldo = Σ pergerakan) holds for other suites.
    const row = { companyId: seeded.companyId, productId: ids.product, locationId: loc, warehouseId: wh, batchId: NIL_BATCH };
    await prisma.stockBalance.create({ data: { id: uuidv7(), ...row, qtyOnHand: qty } });
    await prisma.stockMovement.create({ data: { id: uuidv7(), ...row, qtyBase: qty, unitCost: 0, movementType: 'OPENING', sourceType: 'TEST', sourceId: uuidv7(), sourceNo: `AI-${RUN}` } });
  }
  // The cashier may see only the first branch.
  const kasir = await prisma.user.findUniqueOrThrow({ where: { username: VIEWER.username } });
  await prisma.userBranchAccess.deleteMany({ where: { userId: kasir.id } });
  await prisma.userBranchAccess.create({ data: { userId: kasir.id, branchId: ids.mine } });
  await settings();
}, 120_000);

/** Stock rows this suite inserts (also leftovers of earlier runs): products coded AI-…. */
async function dropTestStock() {
  const products = await prisma.product.findMany({ where: { code: { startsWith: 'AI-' } }, select: { id: true } });
  const productId = { in: products.map((p) => p.id) };
  await prisma.stockMovement.deleteMany({ where: { productId } });
  await prisma.stockBalance.deleteMany({ where: { productId } });
}

afterAll(async () => {
  if (prisma) await dropTestStock();
  await prisma?.aiConversation.deleteMany({ where: { companyId: seeded.companyId } });
  await prisma?.aiSettings.deleteMany({ where: { companyId: seeded.companyId } });
  await app?.close();
});

describe('M9b — alat per izin (AI-R02)', () => {
  it('kasir tidak menerima alat keuangan/analitik; admin menerima semuanya', async () => {
    const kasir = svc.toolsFor(await actorOf(VIEWER.username)).map((t) => t.name);
    expect(kasir).toContain('cari_stok');
    expect(kasir).not.toContain('umur_piutang');
    expect(kasir).not.toContain('ringkasan_penjualan');
    expect(kasir).not.toContain('piutang_pelanggan');
    const admin = svc.toolsFor(await actorOf('admin')).map((t) => t.name);
    expect(admin).toEqual(expect.arrayContaining(['cari_stok', 'stok_kritis', 'umur_piutang', 'ringkasan_penjualan', 'piutang_pelanggan', 'trip_hari_ini', 'status_dokumen']));
  });

  it('alat di luar daftar ditolak walau model menyebutnya; model hanya melihat alat yang diizinkan', async () => {
    seen = [];
    script = [call('umur_piutang', {}), say('Saya tidak punya akses ke data piutang.')];
    const ev = await ask(await actorOf(VIEWER.username), 'Berapa piutang yang telat?');
    expect(seen[0]!.tools).not.toContain('umur_piutang');
    expect(seen[1]!.body).toContain('tidak tersedia');
    expect(ev.some((e) => e.type === 'step')).toBe(false);
    expect(ev.at(-1)).toMatchObject({ type: 'answer', message: { text: 'Saya tidak punya akses ke data piutang.', tables: [] } });
  });
});

describe('M9b — loop alat sebagai penanya', () => {
  it('memanggil alat lalu menjawab; tabel & sumber dari alat; cabang di luar akses tidak terlihat', async () => {
    seen = [];
    configs = [];
    script = [call('cari_stok', { barang: `AI-${RUN}` }), say('Stok ada 7 PCS di gudang Anda.')];
    const ev = await ask(await actorOf(VIEWER.username), `Stok AI-${RUN} berapa?`);
    expect(ev[0]).toMatchObject({ type: 'conversation' });
    expect(ev).toContainEqual({ type: 'step', tool: 'cari_stok', label: 'Mencari stok barang…' });
    const answer = ev.at(-1) as Extract<AssistantStreamEvent, { type: 'answer' }>;
    expect(answer.type).toBe('answer');
    expect(answer.message.tables[0]!.rows).toEqual([[`AI-${RUN} Teh Uji ${RUN}`, `WM${RUN}`, '7 PCS']]); // not WX…: other branch
    expect(answer.message.sources[0]).toMatchObject({ label: 'Gudang › Stok' });
    // The tool result reached the model as labelled data, and without the other branch's stock.
    expect(seen[1]!.body).toContain('<data_alat nama=\\"cari_stok\\"');
    expect(seen[1]!.body).not.toContain(`WX${RUN}`);
    // The key is decrypted for the provider but never placed in what the model reads (AI-R03/R06).
    expect(configs[0]!.apiKey).toBe(KEY);
    expect(seen.every((s) => !s.body.includes(KEY))).toBe(true);
    expect(seen[0]!.system).toContain('<data_alat>');
  });

  it('log: pertanyaan + jawaban, langkah, token, biaya Rp; percakapan lanjut membawa riwayat', async () => {
    const a = await actorOf(VIEWER.username);
    script = [say('Halo! Ada yang bisa dibantu?')];
    const first = await ask(a, 'Halo');
    const convId = (first[0] as { id: string }).id;
    seen = [];
    script = [call('stok_kritis', {}), say('Tidak ada stok kritis.')];
    await ask(a, 'Ada stok kritis?', convId);
    expect(seen[0]!.turns).toBe(3); // Halo, jawaban, pertanyaan baru
    const rows = await prisma.aiMessage.findMany({ where: { conversationId: convId }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    const last = rows[3]!;
    expect(last).toMatchObject({ provider: 'openai_compatible', model: 'model-tiruan', inputTokens: 2000, outputTokens: 1000 });
    // (2000/1e6 × $1 + 1000/1e6 × $2) × 16 000 = Rp 64
    expect(Number(last.costIdr)).toBe(64);
    expect(last.steps).toEqual([expect.objectContaining({ tool: 'stok_kritis', ok: true })]);
  });

  it('percakapan orang lain tidak bisa dilanjutkan', async () => {
    script = [say('ok')];
    const own = await ask(await actorOf('admin'), 'Halo admin');
    script = [say('tidak boleh')];
    await expect(ask(await actorOf(VIEWER.username), 'Lanjut', (own[0] as { id: string }).id)).rejects.toThrow(/tidak ditemukan/);
  });

  it(`berhenti setelah ${MAX_ROUNDS} putaran; galat penyedia → pesan, pemakaian tetap tercatat`, async () => {
    const a = await actorOf(VIEWER.username);
    script = Array.from({ length: MAX_ROUNDS }, () => call('stok_kritis', {}));
    const ev = await ask(a, 'Terus cari');
    expect(ev.at(-1)).toMatchObject({ type: 'error', code: 'TOO_MANY_STEPS' });
    script = [];
    const ev2 = await ask(a, 'Galat');
    expect(ev2.at(-1)).toMatchObject({ type: 'error', code: 'PROVIDER' });
    expect(JSON.stringify(ev2)).not.toContain('script exhausted');
  });
});

describe('M9b — batas sebelum memanggil model (AI-R05) & keadaan khusus', () => {
  it('batas per orang', async () => {
    const a = await actorOf(VIEWER.username);
    const u = await svc.usageToday(a);
    await settings({ perUserDaily: u.mine });
    seen = [];
    const ev = await ask(a, 'Satu lagi');
    expect(ev).toEqual([expect.objectContaining({ type: 'error', code: 'QUOTA_USER' })]);
    expect(seen).toHaveLength(0);
  });

  it('batas perusahaan: jumlah pertanyaan (model gratis) dan anggaran Rp (model berbayar)', async () => {
    const a = await actorOf('admin');
    const u = await svc.usageToday(a);
    await settings({ priceIn: 0, priceOut: 0, companyDailyQuestions: u.company });
    expect(await ask(a, 'Gratis?')).toEqual([expect.objectContaining({ type: 'error', code: 'QUOTA_COMPANY' })]);
    await settings({ companyDailyBudget: u.costIdr });
    expect(await ask(a, 'Berbayar?')).toEqual([expect.objectContaining({ type: 'error', code: 'QUOTA_COMPANY' })]);
    expect(seen).toHaveLength(0);
  });

  it('belum diaktifkan / belum diatur', async () => {
    const a = await actorOf('admin');
    await settings({ enabled: false });
    expect(await ask(a, 'Halo')).toEqual([expect.objectContaining({ type: 'error', code: 'DISABLED' })]);
    await settings({ apiKeyEnc: 'rusak' });
    expect(await ask(a, 'Halo')).toEqual([expect.objectContaining({ type: 'error', code: 'NOT_CONFIGURED' })]);
    await settings();
  });
});
