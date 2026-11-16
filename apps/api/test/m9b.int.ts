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
import { AssistantAdminService } from '../src/modules/assistant/application/assistant-admin.service.js';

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

// ── HTTP (task 4): SSE, own history, feedback, Admin-only settings & log, key never leaves ──
/** supertest parser that keeps an event stream as text. */
const sse = (res: NodeJS.ReadableStream & { setEncoding(e: string): void }, cb: (err: Error | null, body: string) => void) => {
  let d = '';
  res.setEncoding('utf8');
  res.on('data', (c: string) => (d += c));
  res.on('end', () => cb(null, d));
};
const events = (text: string) =>
  text
    .split('\n\n')
    .map((b) => b.split('\n').find((l) => l.startsWith('data: ')))
    .filter((l): l is string => !!l)
    .map((l) => JSON.parse(l.slice(6)) as AssistantStreamEvent);

describe('M9b — API asisten', () => {
  let kasir: Awaited<ReturnType<typeof loginAs>>;
  let admin: Awaited<ReturnType<typeof loginAs>>;
  let convId = '';
  let answerId = '';

  beforeAll(async () => {
    await settings();
    kasir = await loginAs(app, VIEWER.username, VIEWER.password);
    admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  });

  it('POST /assistant/ask mengalirkan langkah lalu jawaban (SSE)', async () => {
    script = [call('cari_stok', { barang: `AI-${RUN}` }), say('Stok 7 PCS.')];
    const res = await kasir.agent.post('/api/v1/assistant/ask').set('x-csrf-token', kasir.csrf).send({ question: `Stok AI-${RUN}?` }).buffer(true).parse(sse as never).expect(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    const ev = events(res.body as string);
    expect(ev.map((e) => e.type)).toEqual(['conversation', 'step', 'answer']);
    convId = (ev[0] as { id: string }).id;
    answerId = (ev[2] as Extract<AssistantStreamEvent, { type: 'answer' }>).message.id;
    expect(res.body as string).not.toContain(KEY);
  });

  it('percakapan orang lain → 404 biasa (bukan aliran); pertanyaan kosong → 400', async () => {
    const other = await prisma.aiConversation.create({ data: { id: uuidv7(), companyId: seeded.companyId, userId: seeded.adminId, title: 'milik admin' } });
    await kasir.agent.post('/api/v1/assistant/ask').set('x-csrf-token', kasir.csrf).send({ question: 'x', conversationId: other.id }).expect(404);
    await kasir.agent.post('/api/v1/assistant/ask').set('x-csrf-token', kasir.csrf).send({ question: '  ' }).expect(400);
    await kasir.agent.get(`/api/v1/assistant/conversations/${other.id}`).expect(404);
  });

  it('riwayat sendiri, umpan balik, kuota & contoh sesuai izin', async () => {
    const list = (await kasir.agent.get('/api/v1/assistant/conversations').expect(200)).body as { id: string }[];
    expect(list.map((c) => c.id)).toContain(convId);
    const detail = (await kasir.agent.get(`/api/v1/assistant/conversations/${convId}`).expect(200)).body as { messages: { role: string }[] };
    expect(detail.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    const fb = await kasir.agent.post(`/api/v1/assistant/messages/${answerId}/feedback`).set('x-csrf-token', kasir.csrf).send({ value: 'down' }).expect(200);
    expect(fb.body).toMatchObject({ id: answerId, feedback: 'down' });
    const q = (await kasir.agent.get('/api/v1/assistant/quota').expect(200)).body as { enabled: boolean; usedToday: number; limitToday: number; examples: string[] };
    expect(q).toMatchObject({ enabled: true, limitToday: 500 });
    expect(q.usedToday).toBeGreaterThan(0);
    expect(q.examples.some((e) => /stok/i.test(e))).toBe(true);
    expect(q.examples.some((e) => /piutang/i.test(e))).toBe(false);
  });

  it('non-Admin tidak bisa membuka pengaturan, pemakaian, dan log (AI-R07)', async () => {
    await kasir.agent.get('/api/v1/assistant/settings').expect(403);
    await kasir.agent.get('/api/v1/assistant/usage').expect(403);
    await kasir.agent.get('/api/v1/assistant/logs').expect(403);
    await kasir.agent.delete(`/api/v1/assistant/logs/${convId}`).set('x-csrf-token', kasir.csrf).expect(403);
  });

  it('pengaturan: key tidak pernah keluar — respons hanya keySet; tersimpan terenkripsi; audit tanpa key (AI-R06)', async () => {
    const got = await admin.agent.get('/api/v1/assistant/settings').expect(200);
    expect(got.body).toMatchObject({ enabled: true, keySet: true, model: 'model-tiruan' });
    expect(JSON.stringify(got.body)).not.toContain(KEY);
    expect(got.body).not.toHaveProperty('apiKey');
    expect(got.body).not.toHaveProperty('apiKeyEnc');
    const NEW = 'kunci-baru-rahasia-xyz';
    const { keySet: _k, isLocal: _l, updatedAt: _u, ...form } = got.body as Record<string, unknown>;
    const body = { ...form, apiKey: NEW };
    const put = await admin.agent.put('/api/v1/assistant/settings').set('x-csrf-token', admin.csrf).send(body).expect(200);
    expect(JSON.stringify(put.body)).not.toContain(NEW);
    const row = await prisma.aiSettings.findUniqueOrThrow({ where: { companyId: seeded.companyId } });
    expect(row.apiKeyEnc).not.toContain(NEW);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'core.ai_settings', companyId: seeded.companyId }, orderBy: { at: 'desc' } });
    expect(JSON.stringify(audit)).not.toContain(NEW);
    // openai_compatible needs a base URL.
    await admin.agent.put('/api/v1/assistant/settings').set('x-csrf-token', admin.csrf).send({ ...body, baseUrl: null }).expect(422);
    // Test the form before saving: the provider is built from it, with the stored key.
    configs = [];
    script = [() => ({ toolCalls: [{ id: 't', name: 'cek_jam', input: {} }], stop: 'tool' as const })];
    const t = await admin.agent.post('/api/v1/assistant/settings/test').set('x-csrf-token', admin.csrf).send({ ...form, model: 'model-lain' }).expect(200);
    expect(t.body).toMatchObject({ ok: true, tools: true });
    expect(configs[0]).toMatchObject({ model: 'model-lain', apiKey: NEW });
    expect(JSON.stringify(t.body)).not.toContain(NEW);
    await settings();
  });

  it('pemakaian 30 hari + perbandingan model; log dengan saringan 👎, rincian alat, hapus', async () => {
    const u = (await admin.agent.get('/api/v1/assistant/usage').expect(200)).body as { days: { questions: number }[]; byUser: { name: string }[]; compare: { model: string; monthlyIdr: number }[] };
    expect(u.days).toHaveLength(30);
    expect(u.days.at(-1)!.questions).toBeGreaterThan(0);
    expect(u.byUser.map((x) => x.name)).toContain('Kasir Test');
    expect(u.compare.map((c) => c.model)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
    expect(u.compare[0]!.monthlyIdr).toBeGreaterThan(u.compare[2]!.monthlyIdr);
    const logs = (await admin.agent.get('/api/v1/assistant/logs').query({ feedback: 'down' }).expect(200)).body as { data: { conversationId: string }[] };
    expect(logs.data).toEqual([expect.objectContaining({ conversationId: convId, question: `Stok AI-${RUN}?`, tools: ['cari_stok'], user: 'Kasir Test' })]);
    const detail = (await admin.agent.get(`/api/v1/assistant/logs/${convId}`).expect(200)).body as unknown;
    expect(detail).toMatchObject({ user: 'Kasir Test', steps: [{ tool: 'cari_stok', ok: true }] });
    await admin.agent.delete(`/api/v1/assistant/logs/${convId}`).set('x-csrf-token', admin.csrf).expect(204);
    await admin.agent.get(`/api/v1/assistant/logs/${convId}`).expect(404);
  });

  it('retensi: pesan > 90 hari dihapus, percakapan kosong ikut hilang (A10)', async () => {
    const old = new Date(Date.now() - 91 * 86_400_000);
    const c = await prisma.aiConversation.create({ data: { id: uuidv7(), companyId: seeded.companyId, userId: seeded.adminId, title: 'lama', createdAt: old, updatedAt: old } });
    await prisma.aiMessage.create({ data: { id: uuidv7(), conversationId: c.id, companyId: seeded.companyId, userId: seeded.adminId, role: 'user', text: 'lama', createdAt: old } });
    expect(await app.get(AssistantAdminService).purgeOld()).toBeGreaterThanOrEqual(1);
    expect(await prisma.aiConversation.findUnique({ where: { id: c.id } })).toBeNull();
  });
});
