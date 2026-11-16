'use client';

import clsx from 'clsx';
import { useId, useState } from 'react';
import { AI_MODEL_PRESETS, aiCostIdr, isLocalUrl, P, type AiSettingsDto, type AiSettingsInput, type AssistantLogRow, type AssistantTestResult } from '@vantor/contracts';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { Checkbox, DataTable, Modal, Notice, PageHeader, Pager, StatCard, Tabs, type Column } from '@/components/kit';
import { Dropdown } from '@/components/dropdown';
import { DateRangeInput } from '@/components/date-picker';
import { useCan } from '@/features/auth/use-me';
import { useAiLogDetail, useAiLogs, useAiSettings, useAiUsage, useDeleteAiLog, useSaveAiSettings, useTestAi, type LogFilter } from '@/features/assistant/admin-api';
import { ApiError } from '@/lib/api';
import { formatDateTime, formatNumber, formatRupiah } from '@/lib/format';

type Tab = 'settings' | 'usage' | 'logs';
const rp = (n: number) => formatRupiah(String(Math.round(n)));
const PROVIDERS = [
  { value: 'openai_compatible', label: 'Kompatibel OpenAI (layanan gratis / lokal / lainnya)' },
  { value: 'anthropic', label: 'Claude (Anthropic)' },
];

/** Administrasi › Asisten AI (spec A9): settings, usage, and the question log. */
export function AssistantAdmin() {
  const canSettings = useCan(P.assistant.settings);
  const canLogs = useCan(P.assistant.logs);
  const tabs = [...(canSettings ? [{ key: 'settings' as const, label: 'Pengaturan' }, { key: 'usage' as const, label: 'Pemakaian' }] : []), ...(canLogs ? [{ key: 'logs' as const, label: 'Log pertanyaan' }] : [])];
  const [tab, setTab] = useState<Tab | null>(null);
  const current = tab ?? tabs[0]?.key ?? null;
  return (
    <>
      <PageHeader title="Asisten AI" description="Layanan AI yang dipakai asisten, batas pemakaian, biaya, dan catatan pertanyaan karyawan. Setiap perubahan pengaturan tercatat di audit log." />
      {tabs.length > 1 ? <Tabs<Tab> value={current ?? 'settings'} onChange={setTab} tabs={tabs} /> : null}
      {current === 'settings' ? <SettingsTab /> : null}
      {current === 'usage' ? <UsageTab /> : null}
      {current === 'logs' ? <LogsTab /> : null}
      {!current ? <p className="text-sm text-muted">Memuat…</p> : null}
    </>
  );
}

// ── Pengaturan ────────────────────────────────────────────────────────────────

type Form = Omit<AiSettingsInput, 'apiKey' | 'clearKey' | 'usdRate' | 'perUserDaily' | 'companyDailyQuestions'> & { apiKey: string; clearKey: boolean; usdRate: string; perUserDaily: string; companyDailyQuestions: string };
const toForm = (s: AiSettingsDto): Form => ({
  enabled: s.enabled,
  provider: s.provider,
  baseUrl: s.baseUrl,
  model: s.model,
  apiKey: '',
  clearKey: false,
  priceIn: s.priceIn,
  priceOut: s.priceOut,
  currency: s.currency,
  usdRate: String(s.usdRate),
  perUserDaily: String(s.perUserDaily),
  companyDailyBudget: s.companyDailyBudget,
  companyDailyQuestions: String(s.companyDailyQuestions),
});
const toInput = (f: Form): AiSettingsInput => ({
  enabled: f.enabled,
  provider: f.provider,
  baseUrl: f.baseUrl?.trim() ? f.baseUrl.trim() : null,
  model: f.model.trim(),
  ...(f.apiKey.trim() ? { apiKey: f.apiKey.trim() } : {}),
  ...(f.clearKey ? { clearKey: true } : {}),
  priceIn: f.priceIn.trim().replace(',', '.'),
  priceOut: f.priceOut.trim().replace(',', '.'),
  currency: f.currency,
  usdRate: Number(f.usdRate),
  perUserDaily: Number(f.perUserDaily),
  companyDailyBudget: f.companyDailyBudget.trim().replace(',', '.'),
  companyDailyQuestions: Number(f.companyDailyQuestions),
});

function SettingsTab() {
  const { data, error, isLoading } = useAiSettings();
  if (error) return <Alert>{error.message}</Alert>;
  if (isLoading || !data) return <p className="text-sm text-muted">Memuat…</p>;
  // Not keyed by `updatedAt`: a save refetches the settings, and remounting would drop "Tersimpan.".
  return <SettingsForm initial={data} />;
}

function SettingsForm({ initial }: { initial: AiSettingsDto }) {
  const uid = useId();
  const [f, setF] = useState<Form>(() => toForm(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState<AssistantTestResult | null>(null);
  const save = useSaveAiSettings();
  const tester = useTestAi();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setSaved(false);
  };
  const paid = Number(f.priceIn) > 0 || Number(f.priceOut) > 0;
  const local = f.provider === 'openai_compatible' && isLocalUrl(f.baseUrl);
  const fail = (e: unknown) => {
    if (e instanceof ApiError) {
      setErrors(e.fieldErrors);
      setFormError(Object.keys(e.fieldErrors).length ? 'Periksa kembali isian yang ditandai.' : e.message);
    } else setFormError('Tidak dapat terhubung ke server.');
  };

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    try {
      await save.mutateAsync(toInput(f));
      setF((x) => ({ ...x, apiKey: '', clearKey: false })); // the key is stored; the field is write-only
      setSaved(true);
    } catch (err) {
      fail(err);
    }
  }
  async function onTest() {
    setTest(null);
    setErrors({});
    setFormError(null);
    try {
      setTest(await tester.mutateAsync(toInput({ ...f, model: f.model || '-' })));
    } catch (err) {
      fail(err);
    }
  }

  const input = (k: keyof Form, label: string, hint?: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} htmlFor={`${uid}-${k}`} error={errors[k]} hint={hint}>
      <Input id={`${uid}-${k}`} value={String(f[k] ?? '')} onChange={(e) => set(k, e.target.value as never)} aria-invalid={!!errors[k]} {...props} />
    </Field>
  );

  return (
    <form onSubmit={onSave} className="space-y-4" noValidate>
      {formError ? <Alert>{formError}</Alert> : null}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Layanan AI</h2>
            <p className="text-[13px] text-muted">Pilih isian siap pakai atau atur sendiri. Model apa pun bisa dipakai selama mendukung pemanggilan alat (tool calling).</p>
          </div>
          <Checkbox label="Aktifkan Asisten AI untuk karyawan" checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {AI_MODEL_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setF((x) => ({ ...x, provider: p.provider, model: p.model || (x.provider === 'openai_compatible' ? x.model : ''), priceIn: p.priceIn, priceOut: p.priceOut, currency: p.currency, baseUrl: p.provider === 'anthropic' ? null : x.provider === 'openai_compatible' ? x.baseUrl : null }));
                setSaved(false);
              }}
              className={clsx('rounded-full px-3.5 py-2 text-[13px]', f.provider === p.provider && (p.model ? f.model === p.model : f.provider === 'openai_compatible') ? 'bg-primary text-primary-foreground' : 'bg-surface-2 hover:brightness-95')}
            >
              {p.label}
              {p.model ? <span className="ml-1.5 opacity-70">${p.priceIn} / ${p.priceOut}</span> : <span className="ml-1.5 opacity-70">Rp 0</span>}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Penyedia" htmlFor={`${uid}-provider`} error={errors.provider}>
            <Dropdown id={`${uid}-provider`} value={f.provider} onChange={(v) => set('provider', v as Form['provider'])} options={PROVIDERS} />
          </Field>
          {input('model', 'Model', f.provider === 'anthropic' ? 'mis. claude-opus-5-5' : 'Nama model persis seperti di layanan, mis. llama-3.3-70b')}
          {input('baseUrl', 'Alamat server (base URL)', f.provider === 'anthropic' ? 'Kosongkan untuk alamat resmi Anthropic' : 'Wajib: alamat API (bukan halaman web penyedia) — mis. https://…/v1, http://localhost:11434/v1, atau Gemini: https://generativelanguage.googleapis.com/v1beta/openai', { placeholder: f.provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://…/v1' })}
          <div className="space-y-1.5">
            {input('apiKey', 'API key', initial.keySet ? 'Tersimpan terenkripsi. Isi hanya untuk mengganti.' : 'Disimpan terenkripsi; tidak pernah ditampilkan lagi.', { type: 'password', autoComplete: 'off', placeholder: initial.keySet ? '•••••••• (tersimpan)' : '' })}
            {initial.keySet ? <Checkbox label="Hapus key yang tersimpan" checked={f.clearKey} onChange={(e) => set('clearKey', e.target.checked)} /> : null}
          </div>
        </div>
        {f.enabled && !local ? (
          <div role="note" className="rounded-card bg-warning-soft px-4 py-3 text-sm text-warning">
            Layanan ini berjalan di luar server Anda: pertanyaan karyawan dan ringkasan data hasil alat (angka, kode, nomor dokumen — tanpa password, telepon, atau data karyawan) dikirim ke penyedia. Pastikan ketentuan layanannya sesuai kebijakan perusahaan.
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={() => void onTest()} disabled={tester.isPending}>
            {tester.isPending ? 'Menguji…' : 'Uji koneksi'}
          </Button>
          {test ? (
            <span role="status" className={clsx('text-sm', test.ok ? (test.tools ? 'text-success' : 'text-warning') : 'text-danger')}>
              {test.message}
              {test.ok ? ` (${formatNumber(test.ms)} ms)` : ''}
            </span>
          ) : null}
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <div>
          <h2 className="font-semibold">Harga & batas</h2>
          <p className="text-[13px] text-muted">Harga per 1 juta token dari halaman harga penyedia. Model gratis: isi 0, batas perusahaan memakai jumlah pertanyaan.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          {input('priceIn', 'Harga token masuk', 'per 1 jt token', { inputMode: 'decimal' })}
          {input('priceOut', 'Harga token keluar', 'per 1 jt token', { inputMode: 'decimal' })}
          <Field label="Mata uang harga" htmlFor={`${uid}-currency`}>
            <Dropdown id={`${uid}-currency`} value={f.currency} onChange={(v) => set('currency', v as Form['currency'])} options={[{ value: 'USD', label: 'USD' }, { value: 'IDR', label: 'Rupiah' }]} />
          </Field>
          {input('usdRate', 'Kurs Rp per USD', undefined, { inputMode: 'numeric', disabled: f.currency !== 'USD' })}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {input('perUserDaily', 'Batas per orang', 'pertanyaan per hari', { inputMode: 'numeric' })}
          {input('companyDailyBudget', 'Anggaran perusahaan per hari (Rp)', paid ? 'Berlaku — model berbayar' : 'Tidak dipakai untuk model gratis', { inputMode: 'decimal', disabled: !paid })}
          {input('companyDailyQuestions', 'Batas pertanyaan perusahaan per hari', paid ? 'Tidak dipakai untuk model berbayar' : 'Berlaku — model gratis', { inputMode: 'numeric', disabled: paid })}
        </div>
        {paid ? (
          <p className="text-xs text-muted">
            Contoh: satu pertanyaan ± 3.000 token masuk + 300 token keluar ≈ {rp(aiCostIdr({ inputTokens: 3000, outputTokens: 300 }, { priceIn: f.priceIn || '0', priceOut: f.priceOut || '0', currency: f.currency, usdRate: Number(f.usdRate) || 0 }))}.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button type="submit" disabled={save.isPending}>
            Simpan
          </Button>
          <span className="text-xs text-muted">{initial.updatedAt ? `Terakhir diubah ${formatDateTime(initial.updatedAt)}` : 'Belum pernah diatur'}</span>
          {saved ? <Notice>Tersimpan.</Notice> : null}
        </div>
      </Card>
    </form>
  );
}

// ── Pemakaian ─────────────────────────────────────────────────────────────────

function UsageTab() {
  const { data, error, isLoading } = useAiUsage();
  const settings = useAiSettings();
  if (error) return <Alert>{error.message}</Alert>;
  if (isLoading || !data) return <p className="text-sm text-muted">Memuat…</p>;
  const sum = data.days.reduce((a, d) => ({ q: a.q + d.questions, i: a.i + d.inputTokens, o: a.o + d.outputTokens, c: a.c + d.costIdr, up: a.up + d.up, down: a.down + d.down }), { q: 0, i: 0, o: 0, c: 0, up: 0, down: 0 });
  const max = Math.max(1, ...data.days.map((d) => d.questions));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Pertanyaan · 30 hari" value={formatNumber(sum.q)} />
        <StatCard label="Token masuk / keluar" value={`${formatNumber(Math.round(sum.i / 1000))}k / ${formatNumber(Math.round(sum.o / 1000))}k`} />
        <StatCard label="Biaya · 30 hari" value={rp(sum.c)} hint={settings.data?.model ? settings.data.model : undefined} />
        <StatCard label="Umpan balik" value={`👍 ${sum.up} · 👎 ${sum.down}`} />
      </div>
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">Pertanyaan per hari</h2>
        <div className="flex h-36 items-end gap-1" role="img" aria-label="Grafik jumlah pertanyaan per hari, 30 hari terakhir">
          {data.days.map((d) => (
            <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.date}: ${d.questions} pertanyaan · ${rp(d.costIdr)}`}>
              <div className={clsx('rounded-t-[3px]', d.questions ? 'bg-[#4338CA]' : 'bg-surface-2')} style={{ height: `${Math.max(3, (d.questions / max) * 100)}%` }} />
            </div>
          ))}
        </div>
        <div className="flex justify-between text-[11px] text-muted">
          <span>{data.days[0]?.date}</span>
          <span>{data.days.at(-1)?.date}</span>
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3 p-5">
          <h2 className="font-semibold">Per orang</h2>
          <DataTable
            rows={data.byUser}
            rowKey={(r) => r.userId}
            empty="Belum ada pertanyaan."
            columns={[
              { key: 'n', header: 'Nama', render: (r) => r.name },
              { key: 'q', header: 'Pertanyaan', className: 'text-right', render: (r) => formatNumber(r.questions) },
              { key: 'c', header: 'Biaya', className: 'text-right', render: (r) => rp(r.costIdr) },
            ]}
          />
        </Card>
        <Card className="space-y-3 p-5">
          <div>
            <h2 className="font-semibold">Perkiraan biaya bulanan per model</h2>
            <p className="text-[13px] text-muted">Token 30 hari terakhir dihitung dengan harga tiap model.</p>
          </div>
          <DataTable
            rows={data.compare}
            rowKey={(r) => r.model}
            columns={[
              { key: 'm', header: 'Model', render: (r) => (r.model === settings.data?.model ? <strong>{r.label} · dipakai</strong> : r.label) },
              { key: 'c', header: 'Per bulan', className: 'text-right', render: (r) => rp(r.monthlyIdr) },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}

// ── Log pertanyaan ────────────────────────────────────────────────────────────

function LogsTab() {
  const [f, setF] = useState<LogFilter>({ userId: '', from: '', to: '', feedback: '', page: 1 });
  const [open, setOpen] = useState<string | null>(null);
  const logs = useAiLogs(f);
  const usage = useAiUsage(useCan(P.assistant.settings));
  const users = usage.data?.byUser ?? [];
  const columns: Column<AssistantLogRow>[] = [
    { key: 'at', header: 'Waktu', className: 'whitespace-nowrap', render: (r) => formatDateTime(r.at) },
    { key: 'u', header: 'Pengguna', render: (r) => r.user },
    {
      key: 'q',
      header: 'Pertanyaan',
      render: (r) => (
        <button type="button" onClick={() => setOpen(r.conversationId)} className="max-w-[28rem] truncate text-left hover:underline">
          {r.question || '—'}
        </button>
      ),
    },
    { key: 't', header: 'Alat', render: (r) => (r.tools.length ? r.tools.join(', ') : '—') },
    { key: 'c', header: 'Biaya', className: 'text-right whitespace-nowrap', render: (r) => rp(r.costIdr) },
    { key: 'd', header: 'Durasi', className: 'text-right whitespace-nowrap', render: (r) => `${(r.durationMs / 1000).toFixed(1)} dtk` },
    { key: 'f', header: '', render: (r) => (r.feedback === 'up' ? '👍' : r.feedback === 'down' ? '👎' : '') },
  ];
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">Log disimpan 90 hari lalu dihapus otomatis. Hanya Admin yang bisa membukanya.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Dropdown label="Pengguna" variant="filter" prefix="Pengguna" value={f.userId} onChange={(v) => setF({ ...f, userId: v, page: 1 })} options={[{ value: '', label: 'Semua' }, ...users.map((u) => ({ value: u.userId, label: u.name }))]} />
        <DateRangeInput value={{ from: f.from, to: f.to }} onChange={(r) => setF({ ...f, from: r.from, to: r.to, page: 1 })} />
        <Dropdown label="Umpan balik" variant="filter" prefix="Umpan balik" value={f.feedback} onChange={(v) => setF({ ...f, feedback: v as LogFilter['feedback'], page: 1 })} options={[{ value: '', label: 'Semua' }, { value: 'down', label: '👎 saja' }]} />
      </div>
      {logs.error ? <Alert>{logs.error.message}</Alert> : null}
      <DataTable rows={logs.data?.data} rowKey={(r) => r.messageId} columns={columns} loading={logs.isLoading} empty="Belum ada pertanyaan yang cocok." />
      {logs.data ? <Pager page={f.page} pageSize={logs.data.meta.pageSize} total={logs.data.meta.total} onPage={(p) => setF({ ...f, page: p })} /> : null}
      <LogDetail id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function LogDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data, error } = useAiLogDetail(id);
  const del = useDeleteAiLog();
  const [confirm, setConfirm] = useState(false);
  const close = () => {
    setConfirm(false);
    onClose();
  };
  return (
    <Modal open={!!id} onClose={close} title="Rincian percakapan" wide>
      {error ? <Alert>{error.message}</Alert> : null}
      {!data ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : (
        <div className="space-y-4">
          <p className="text-[13px] text-muted">
            {data.user} · {data.conversation.title} · {formatDateTime(data.conversation.updatedAt)}
          </p>
          <ol className="space-y-3">
            {data.conversation.messages.map((m) => (
              <li key={m.id} className={clsx('rounded-card px-3.5 py-2.5 text-sm', m.role === 'user' ? 'bg-surface-2' : 'border border-border')}>
                <div className="mb-1 text-[11px] text-muted">
                  {m.role === 'user' ? 'Pertanyaan' : 'Jawaban'} · {formatDateTime(m.createdAt)}
                  {m.feedback ? ` · ${m.feedback === 'up' ? '👍' : '👎'}` : ''}
                </div>
                <p className="whitespace-pre-wrap">{m.text}</p>
                {data.steps.filter((s) => s.messageId === m.id).length ? (
                  <ul className="mt-2 space-y-1 border-t border-border pt-2 text-xs">
                    {data.steps
                      .filter((s) => s.messageId === m.id)
                      .map((s, i) => (
                        <li key={i} className={s.ok ? 'text-muted' : 'text-danger'}>
                          <code>{s.tool}</code> {JSON.stringify(s.input)} → {s.summary}
                        </li>
                      ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            {confirm ? (
              <>
                <span className="text-sm">Hapus percakapan ini dari log? Tidak bisa dibatalkan.</span>
                <Button type="button" variant="danger" disabled={del.isPending} onClick={() => void del.mutateAsync(id!).then(close)}>
                  Ya, hapus
                </Button>
                <Button type="button" variant="ghost" onClick={() => setConfirm(false)}>
                  Batal
                </Button>
              </>
            ) : (
              <Button type="button" variant="secondary" onClick={() => setConfirm(true)}>
                Hapus dari log
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
