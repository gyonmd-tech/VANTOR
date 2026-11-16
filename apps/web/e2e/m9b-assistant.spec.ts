import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

// M9b (ADR-035): ask → tool step → answer with table, source link and 👍; the "Tanya AI" panel.
// The provider is a scripted OpenAI-compatible server on localhost (no key, no data leaves the PC).
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const shots = process.env.PROFILE_SHOTS;

let server: Server;
let baseUrl = '';
const seenTools: string[][] = [];

/** First call of a question: ask for `stok_kritis`; after the tool result: answer in text. */
function reply(body: { messages: { role: string }[]; tools?: { function: { name: string } }[] }) {
  seenTools.push((body.tools ?? []).map((t) => t.function.name));
  const afterTool = body.messages.at(-1)?.role === 'tool';
  const message = afterTool
    ? { role: 'assistant', content: 'Ada beberapa barang di bawah minimum. **Periksa tabel** di bawah untuk saran jumlah pesan.' }
    : { role: 'assistant', content: null, tool_calls: [{ id: `c${Date.now()}`, type: 'function', function: { name: 'stok_kritis', arguments: '{}' } }] };
  return { model: 'model-tiruan', choices: [{ message, finish_reason: afterTool ? 'stop' : 'tool_calls' }], usage: { prompt_tokens: 900, completion_tokens: 60 } };
}

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(reply(JSON.parse(raw || '{}'))));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function login(page: Page, who: { username: string; password: string } = admin) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(who.username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(who.password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });
}

async function csrf(page: Page) {
  const c = (await page.context().cookies()).find((x) => x.name === 'csrf');
  return { 'x-csrf-token': decodeURIComponent(c?.value ?? '') };
}

/**
 * Puts the company's AI settings back. Registered as soon as a test changes them and run in the
 * test's `finally` and again in `afterEach` (its own timeout): a test that runs out of time must
 * not leave the owner's real provider pointing at this suite's fake server.
 */
let restoreSettings: (() => Promise<void>) | null = null;
function putBackLater(page: Page, form: Record<string, unknown>, headers: Record<string, string>) {
  const f = form as { model: string; baseUrl: string | null; provider: string };
  // Never-saved settings have no model/base URL yet: restore them switched off.
  const incomplete = !f.model || (f.provider === 'openai_compatible' && !f.baseUrl);
  const data = incomplete ? { ...form, enabled: false, model: f.model || 'belum-diatur', baseUrl: f.baseUrl ?? 'http://localhost:11434/v1' } : form;
  restoreSettings = async () => {
    expect((await page.request.put('/api/v1/assistant/settings', { data, headers, timeout: 30_000 })).status()).toBe(200);
    restoreSettings = null;
  };
}
test.afterEach(async () => {
  await restoreSettings?.();
});

test('Asisten AI: tanya → langkah → jawaban + tabel + sumber; panel Tanya AI', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await login(page);

  // Point the company at the scripted provider; put the previous settings back afterwards.
  const before = await (await page.request.get('/api/v1/assistant/settings')).json();
  const form = Object.fromEntries(Object.entries(before as Record<string, unknown>).filter(([k]) => !['keySet', 'isLocal', 'updatedAt'].includes(k)));
  // A stored key is kept as is (it only goes to this local fake server).
  const headers = await csrf(page);
  putBackLater(page, form, headers);
  const put = await page.request.put('/api/v1/assistant/settings', { data: { ...form, enabled: true, provider: 'openai_compatible', baseUrl, model: 'model-tiruan', priceIn: '0', priceOut: '0', currency: 'USD', perUserDaily: 10_000, companyDailyQuestions: 1_000_000 }, headers });
  expect(put.status()).toBe(200);

  try {
    await page.goto('/assistant');
    await expect(page.getByRole('heading', { name: 'Asisten AI' })).toBeVisible();
    const example = page.getByRole('button', { name: 'Barang apa saja yang stoknya di bawah minimum?', exact: true });
    await expect(example).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/m9b-assistant-empty.png` });
    await example.click();

    const answer = page.getByTestId('assistant-answer').last();
    await expect(answer).toContainText('Periksa tabel', { timeout: 30_000 });
    await expect(answer.getByText(/Di bawah minimum \(\d+\)/)).toBeVisible();
    // Source chip (v0.10.2): the whole chip links to the page the data came from.
    await expect(answer.getByRole('link', { name: /Gudang › Titik pesan ulang/ })).toHaveAttribute('href', '/inventory/reorder');
    await expect(page).toHaveURL(/\/assistant\?c=/);
    // Only permitted tools reach the model; the admin holds them all.
    expect(seenTools[0]).toEqual(expect.arrayContaining(['stok_kritis', 'cari_stok', 'status_dokumen']));

    await answer.getByRole('button', { name: 'Jawaban membantu' }).click();
    await expect(answer.getByRole('button', { name: 'Jawaban membantu' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('navigation', { name: 'Riwayat percakapan' }).getByText(/di bawah minimum/).first()).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/m9b-assistant-answer.png` });

    // The side panel from any page.
    await page.goto('/dashboard');
    await page.getByTestId('ask-ai').filter({ visible: true }).first().click();
    const panel = page.getByRole('dialog', { name: 'Tanya AI' });
    await expect(panel).toBeVisible();
    await panel.getByLabel('Pertanyaan untuk Asisten AI').fill('Stok apa yang kritis?');
    await panel.getByRole('button', { name: 'Kirim pertanyaan' }).click();
    await expect(panel.getByTestId('assistant-answer')).toContainText('Periksa tabel', { timeout: 30_000 });
    if (shots) await page.screenshot({ path: `${shots}/m9b-assistant-panel.png` });
    await panel.getByRole('button', { name: 'Tutup' }).click();

    // Kantor 3D: the narrator's "Tanya Vantor AI ›" opens the same panel.
    await page.goto('/office');
    await page.getByRole('button', { name: 'Tanya Vantor AI' }).click();
    await expect(page.getByRole('dialog', { name: 'Tanya AI' })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/m9b-assistant-office.png` });

    // Phone: one column, history behind a button.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/assistant');
    await expect(page.getByLabel('Pertanyaan untuk Asisten AI')).toBeVisible();
    await page.getByRole('button', { name: 'Riwayat' }).click();
    await expect(page.getByRole('navigation', { name: 'Riwayat percakapan' })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/m9b-assistant-phone.png` });
  } finally {
    await restoreSettings?.();
  }
});

const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';

test('Administrasi › Asisten AI: atur lewat form, uji koneksi, pemakaian, log; non-Admin ditolak', async ({ page, browser }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await login(page);
  const before = await (await page.request.get('/api/v1/assistant/settings')).json();
  const form = Object.fromEntries(Object.entries(before as Record<string, unknown>).filter(([k]) => !['keySet', 'isLocal', 'updatedAt'].includes(k)));
  const headers = await csrf(page);
  putBackLater(page, form, headers);

  try {
    await page.goto('/admin/assistant');
    await expect(page.getByRole('heading', { name: 'Asisten AI' })).toBeVisible();
    await page.getByRole('button', { name: /Model gratis \/ lokal/ }).click();
    await page.getByLabel('Model', { exact: true }).fill('model-tiruan');
    await page.getByLabel('Alamat server (base URL)').fill(baseUrl);
    // Independent of how many questions the admin already asked today (the limit is restored below).
    await page.getByLabel('Batas per orang').fill('10000');
    await page.getByRole('button', { name: 'Uji koneksi' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Tersambung ke model-tiruan' })).toBeVisible({ timeout: 20_000 });
    const enable = page.getByLabel('Aktifkan Asisten AI untuk karyawan');
    if (!(await enable.isChecked())) await enable.check();
    // A local provider: no "data leaves the server" warning.
    await expect(page.getByRole('note')).toHaveCount(0);
    await page.getByRole('button', { name: 'Simpan' }).click();
    await expect(page.getByText('Tersimpan.')).toBeVisible();
    const saved = await (await page.request.get('/api/v1/assistant/settings')).json();
    expect(saved).toMatchObject({ enabled: true, provider: 'openai_compatible', model: 'model-tiruan', baseUrl, isLocal: true, priceIn: '0' });
    if (shots) await page.screenshot({ path: `${shots}/m9b-admin-settings.png`, fullPage: true });

    // Ask once so usage and the log have a fresh row.
    await page.goto('/assistant');
    await page.getByLabel('Pertanyaan untuk Asisten AI').fill('Stok kritis untuk log?');
    await page.getByRole('button', { name: 'Kirim pertanyaan' }).click();
    await expect(page.getByTestId('assistant-answer').last()).toContainText('Periksa tabel', { timeout: 30_000 });

    await page.goto('/admin/assistant');
    await page.getByRole('tab', { name: 'Pemakaian' }).click();
    await expect(page.getByText('Pertanyaan per hari')).toBeVisible();
    await expect(page.getByText('Claude Opus 5.5')).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/m9b-admin-usage.png`, fullPage: true });

    await page.getByRole('tab', { name: 'Log pertanyaan' }).click();
    await page.getByRole('button', { name: 'Stok kritis untuk log?' }).first().click();
    const detail = page.getByRole('dialog', { name: 'Rincian percakapan' });
    await expect(detail.getByText(/stok_kritis/).first()).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/m9b-admin-log.png` });
    await detail.getByRole('button', { name: 'Hapus dari log' }).click();
    await detail.getByRole('button', { name: 'Ya, hapus' }).click();
    await expect(detail).toBeHidden();
  } finally {
    await restoreSettings?.();
  }

  // A cashier (demo account) cannot open the settings, usage or log.
  if (demoPassword) {
    const ctx = await browser.newContext();
    const kasir = await ctx.newPage();
    await login(kasir, { username: 'kasir.bks', password: demoPassword });
    expect((await kasir.request.get('/api/v1/assistant/settings')).status()).toBe(403);
    expect((await kasir.request.get('/api/v1/assistant/logs')).status()).toBe(403);
    await ctx.close();
  }
});
