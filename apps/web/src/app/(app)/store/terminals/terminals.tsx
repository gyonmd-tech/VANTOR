'use client';

import { DEFAULT_DEVICE_PROFILE, DISPLAY_KINDS, EDC_KINDS, P, PAYMENT_METHODS, PRINTER_KINDS, PROVIDER_METHODS, SCALE_KINDS, type DeviceProfile, type DisplayKind, type EdcKind, type PrinterKind, type ProviderDto, type ProviderMethod, type ScaleKind, type TerminalDto } from '@vantor/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Checkbox, DataTable, Modal, Notice, PageHeader, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { posKeys, useProviders, useStoreBanks, useTerminals } from '@/features/pos/api';
import { useStores } from '@/features/pos/store-ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatRupiah } from '@/lib/format';

type Tab = 'terminals' | 'providers';

/** Terminals (activation codes, revoke — ADR-025 §3) and payment providers with MDR (ADR-026). */
export function Terminals() {
  const qc = useQueryClient();
  const canTerminal = useCan(P.posTerminal.manage);
  const canProvider = useCan(P.posProvider.manage);
  const [tab, setTab] = useState<Tab>(canTerminal ? 'terminals' : 'providers');
  const terminals = useTerminals();
  const providers = useProviders();
  const [edit, setEdit] = useState<TerminalDto | 'new' | null>(null);
  const [prov, setProv] = useState<ProviderDto | 'new' | null>(null);
  const [code, setCode] = useState<{ terminal: string; code: string; expiresAt: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [e, setE] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>, m: string) => {
    setE(null);
    try {
      await fn();
      setMsg(m);
      await qc.invalidateQueries({ queryKey: posKeys.all });
    } catch (x) {
      setE(x instanceof ApiError ? x.message : 'Gagal');
    }
  };
  return (
    <>
      <PageHeader
        title="Terminal & pembayaran"
        description="Setiap PC/tablet kasir diaktifkan dengan kode sekali pakai dan bisa dicabut kapan saja. Penyedia non-tunai menentukan tarif MDR dan rekening pencairan."
        actions={tab === 'terminals' && canTerminal ? <Button onClick={() => setEdit('new')}>+ Terminal</Button> : tab === 'providers' && canProvider ? <Button onClick={() => setProv('new')}>+ Penyedia</Button> : undefined}
      />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[...(canTerminal ? [{ key: 'terminals' as const, label: 'Terminal kasir', count: terminals.data?.length }] : []), { key: 'providers', label: 'Penyedia pembayaran', count: providers.data?.length }]} />
      {msg ? <Notice>{msg}</Notice> : null}
      {e ? <Alert>{e}</Alert> : null}
      {code ? (
        <div className="rounded-panel bg-accent p-5 text-accent-foreground">
          <p className="text-sm">Kode aktivasi {code.terminal} — ketik di perangkat kasir (menu /pos). Berlaku sampai {formatDateTime(code.expiresAt)}, sekali pakai.</p>
          <p className="mt-2 font-mono text-4xl tracking-[0.3em]" data-testid="activation-code">
            {code.code}
          </p>
        </div>
      ) : null}
      {tab === 'terminals' ? (
        <DataTable<TerminalDto>
          rows={terminals.data}
          loading={terminals.isLoading}
          rowKey={(r) => r.id}
          empty="Belum ada terminal."
          columns={[
            { key: 'code', header: 'Kode', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'name', header: 'Nama', render: (r) => <span className="font-medium">{r.name}</span> },
            { key: 'store', header: 'Toko', render: (r) => `${r.branch.code} · rak ${r.location.code}` },
            { key: 'w', header: 'Struk', render: (r) => `${r.receiptWidth} mm` },
            { key: 'now', header: 'Sekarang', render: (r) => (r.openSession ? `Sesi ${r.openSession.cashier}` : r.openDay ? `Hari ${r.openDay.businessDate} buka` : '–') },
            { key: 'sync', header: 'Sinkron offline', render: (r) => (r.lastSyncAt || r.numbersLeft !== null ? <span className="text-xs">{r.lastSyncAt ? formatDateTime(r.lastSyncAt) : 'belum'}{r.queueReported ? ` · ${r.queueReported} menunggu` : ''}{r.numbersLeft !== null ? ` · sisa nomor ${r.numbersLeft}` : ''}</span> : '–') },
            { key: 'dev', header: 'Perangkat', render: (r) => (!r.isActive ? <Badge tone="warning">Nonaktif</Badge> : r.activated ? <Badge tone="success">Aktif · {r.lastSeenAt ? formatDateTime(r.lastSeenAt) : ''}</Badge> : r.activationPending ? <Badge tone="info">Menunggu aktivasi</Badge> : <Badge tone="neutral">Belum aktif</Badge>) },
            {
              key: 'a',
              header: '',
              render: (r) =>
                canTerminal ? (
                  <span className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Kode aktivasi ${r.code}`}
                      onClick={() =>
                        void act(async () => {
                          const a = await api<{ activationCode: string; expiresAt: string }>(`/store/terminals/${r.id}/activation`, { method: 'POST' });
                          setCode({ terminal: r.code, code: a.activationCode, expiresAt: a.expiresAt });
                        }, `Kode aktivasi ${r.code} dibuat.`)
                      }
                    >
                      Kode aktivasi
                    </Button>
                    {r.activated ? (
                      <Button variant="ghost" size="sm" aria-label={`Cabut ${r.code}`} onClick={() => window.confirm(`Cabut perangkat ${r.code}? Kasir harus mengaktifkan ulang.`) && void act(() => api(`/store/terminals/${r.id}/revoke`, { method: 'POST' }), `Perangkat ${r.code} dicabut.`)}>
                        Cabut
                      </Button>
                    ) : null}
                    <Button variant="ghost" size="sm" aria-label={`Ubah ${r.code}`} onClick={() => setEdit(r)}>
                      Ubah
                    </Button>
                  </span>
                ) : null,
            },
          ]}
        />
      ) : (
        <DataTable<ProviderDto>
          rows={providers.data}
          loading={providers.isLoading}
          rowKey={(r) => r.id}
          empty="Belum ada penyedia."
          columns={[
            { key: 'code', header: 'Kode', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'name', header: 'Nama', render: (r) => <span className="font-medium">{r.name}</span> },
            { key: 'm', header: 'Metode', render: (r) => PAYMENT_METHODS[r.method] },
            { key: 'mdr', header: 'MDR', className: 'text-right', render: (r) => `${Number(r.mdrPct)}%` },
            { key: 'bank', header: 'Cair ke', render: (r) => r.bankCashAccount?.name ?? '–' },
            { key: 'open', header: 'Belum cair', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.unsettled)}</span> },
            { key: 'st', header: 'Status', render: (r) => (r.isActive ? <Badge tone="success">Aktif</Badge> : <Badge tone="warning">Nonaktif</Badge>) },
            { key: 'a', header: '', render: (r) => (canProvider ? <Button variant="ghost" size="sm" aria-label={`Ubah ${r.code}`} onClick={() => setProv(r)}>Ubah</Button> : null) },
          ]}
        />
      )}
      <TerminalForm
        value={edit}
        onClose={() => setEdit(null)}
        onSaved={(m) => {
          setEdit(null);
          setMsg(m);
          void qc.invalidateQueries({ queryKey: posKeys.all });
        }}
      />
      <ProviderForm
        value={prov}
        onClose={() => setProv(null)}
        onSaved={(m) => {
          setProv(null);
          setMsg(m);
          void qc.invalidateQueries({ queryKey: posKeys.all });
        }}
      />
    </>
  );
}

function TerminalForm({ value, onClose, onSaved }: { value: TerminalDto | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const uid = useId();
  const stores = useStores();
  const t = value && value !== 'new' ? value : null;
  const [form, setForm] = useState<{ code: string; name: string; warehouseId: string; receiptWidth: number; isActive: boolean; deviceProfile: DeviceProfile }>({ code: '', name: '', warehouseId: '', receiptWidth: 80, isActive: true, deviceProfile: DEFAULT_DEVICE_PROFILE });
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = value === 'new' ? 'new' : (t?.id ?? null);
  if (key !== loadedFor) {
    setLoadedFor(key);
    setForm(t ? { code: t.code, name: t.name, warehouseId: t.warehouse.id, receiptWidth: t.receiptWidth, isActive: t.isActive, deviceProfile: t.deviceProfile } : { code: '', name: '', warehouseId: '', receiptWidth: 80, isActive: true, deviceProfile: DEFAULT_DEVICE_PROFILE });
  }
  const [e, setE] = useState<string | null>(null);
  const whs = (stores.data ?? []).flatMap((s) => s.warehouses.map((w) => ({ ...w, store: s.code })));
  return (
    <Modal open={!!value} onClose={onClose} title={t ? `Ubah terminal ${t.code}` : 'Terminal baru'}>
      <form
        className="space-y-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          setE(null);
          try {
            await api(t ? `/store/terminals/${t.id}` : '/store/terminals', { method: t ? 'PUT' : 'POST', body: form });
            onSaved(`Terminal ${form.code} disimpan.`);
          } catch (x) {
            setE(x instanceof ApiError ? x.message : 'Gagal menyimpan');
          }
        }}
      >
        {e ? <Alert>{e}</Alert> : null}
        <Field label="Kode" htmlFor={`${uid}-c`}>
          <Input id={`${uid}-c`} className="font-mono" value={form.code} onChange={(x) => setForm({ ...form, code: x.target.value.toUpperCase() })} />
        </Field>
        <Field label="Nama" htmlFor={`${uid}-n`}>
          <Input id={`${uid}-n`} value={form.name} onChange={(x) => setForm({ ...form, name: x.target.value })} />
        </Field>
        <Field label="Gudang toko" htmlFor={`${uid}-w`}>
          <select id={`${uid}-w`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={form.warehouseId} onChange={(x) => setForm({ ...form, warehouseId: x.target.value })}>
            <option value="">Pilih…</option>
            {whs.map((w) => (
              <option key={w.id} value={w.id}>
                {w.store} · {w.code} {w.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Lebar struk" htmlFor={`${uid}-r`}>
          <select id={`${uid}-r`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={form.receiptWidth} onChange={(x) => setForm({ ...form, receiptWidth: Number(x.target.value) })}>
            <option value={58}>58 mm</option>
            <option value={80}>80 mm</option>
          </select>
        </Field>
        <fieldset className="space-y-2 rounded-card bg-surface-2 p-3">
          <legend className="px-1 text-sm font-medium">Perangkat</legend>
          <DeviceSelect id={`${uid}-pr`} label="Printer struk" options={PRINTER_KINDS} value={form.deviceProfile.printer.kind} onChange={(v) => setForm({ ...form, deviceProfile: { ...form.deviceProfile, printer: { ...form.deviceProfile.printer, kind: v as PrinterKind } } })} />
          <div className="flex flex-wrap gap-4">
            <Checkbox id={`${uid}-cut`} label="Potong kertas otomatis" checked={form.deviceProfile.printer.cut} onChange={(x) => setForm({ ...form, deviceProfile: { ...form.deviceProfile, printer: { ...form.deviceProfile.printer, cut: x.target.checked } } })} />
            <Checkbox id={`${uid}-dr`} label="Buka laci saat bayar tunai" checked={form.deviceProfile.printer.drawerOnCash} onChange={(x) => setForm({ ...form, deviceProfile: { ...form.deviceProfile, printer: { ...form.deviceProfile.printer, drawerOnCash: x.target.checked } } })} />
          </div>
          <DeviceSelect id={`${uid}-dp`} label="Layar pelanggan" options={DISPLAY_KINDS} value={form.deviceProfile.display.kind} onChange={(v) => setForm({ ...form, deviceProfile: { ...form.deviceProfile, display: { kind: v as DisplayKind } } })} />
          <DeviceSelect id={`${uid}-sc`} label="Timbangan" options={SCALE_KINDS} value={form.deviceProfile.scale.kind} onChange={(v) => setForm({ ...form, deviceProfile: { ...form.deviceProfile, scale: { ...form.deviceProfile.scale, kind: v as ScaleKind } } })} />
          <DeviceSelect id={`${uid}-edc`} label="Mesin EDC" options={EDC_KINDS} value={form.deviceProfile.edc.kind} onChange={(v) => setForm({ ...form, deviceProfile: { ...form.deviceProfile, edc: { kind: v as EdcKind } } })} />
          <p className="text-xs text-muted">Printer & timbangan USB/serial dihubungkan sekali di PC kasir (tombol di layar kasir; Chrome/Edge). Mode kiosk: jalankan Chrome dengan <code>--kiosk-printing</code>.</p>
        </fieldset>
        <Checkbox id={`${uid}-a`} label="Aktif" checked={form.isActive} onChange={(x) => setForm({ ...form, isActive: x.target.checked })} />
        <Button type="submit" className="w-full">
          Simpan
        </Button>
      </form>
    </Modal>
  );
}

function ProviderForm({ value, onClose, onSaved }: { value: ProviderDto | 'new' | null; onClose: () => void; onSaved: (m: string) => void }) {
  const uid = useId();
  const banks = useStoreBanks(!!value);
  const p = value && value !== 'new' ? value : null;
  const [form, setForm] = useState({ code: '', name: '', method: 'QRIS' as ProviderMethod, mdrPct: '0', bankCashAccountId: '', isActive: true });
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = value === 'new' ? 'new' : (p?.id ?? null);
  if (key !== loadedFor) {
    setLoadedFor(key);
    setForm(p ? { code: p.code, name: p.name, method: p.method, mdrPct: String(Number(p.mdrPct)), bankCashAccountId: p.bankCashAccount?.id ?? '', isActive: p.isActive } : { code: '', name: '', method: 'QRIS', mdrPct: '0', bankCashAccountId: '', isActive: true });
  }
  const [e, setE] = useState<string | null>(null);
  return (
    <Modal open={!!value} onClose={onClose} title={p ? `Ubah ${p.name}` : 'Penyedia baru'}>
      <form
        className="space-y-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          setE(null);
          try {
            await api(p ? `/store/providers/${p.id}` : '/store/providers', { method: p ? 'PUT' : 'POST', body: { ...form, bankCashAccountId: form.bankCashAccountId || null } });
            onSaved(`${form.name} disimpan.`);
          } catch (x) {
            setE(x instanceof ApiError ? x.message : 'Gagal menyimpan');
          }
        }}
      >
        {e ? <Alert>{e}</Alert> : null}
        <Field label="Kode" htmlFor={`${uid}-c`}>
          <Input id={`${uid}-c`} className="font-mono" value={form.code} onChange={(x) => setForm({ ...form, code: x.target.value.toUpperCase() })} />
        </Field>
        <Field label="Nama" htmlFor={`${uid}-n`}>
          <Input id={`${uid}-n`} value={form.name} onChange={(x) => setForm({ ...form, name: x.target.value })} />
        </Field>
        <Field label="Metode" htmlFor={`${uid}-m`}>
          <select id={`${uid}-m`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={form.method} onChange={(x) => setForm({ ...form, method: x.target.value as ProviderMethod })}>
            {PROVIDER_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHODS[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="MDR (%)" htmlFor={`${uid}-d`} hint="Potongan penyedia dari tiap transaksi, mis. 0,7">
          <Input id={`${uid}-d`} inputMode="decimal" value={form.mdrPct} onChange={(x) => setForm({ ...form, mdrPct: x.target.value.replace(',', '.') })} />
        </Field>
        <Field label="Dana cair ke" htmlFor={`${uid}-b`}>
          <select id={`${uid}-b`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={form.bankCashAccountId} onChange={(x) => setForm({ ...form, bankCashAccountId: x.target.value })}>
            <option value="">–</option>
            {(banks.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </select>
        </Field>
        <Checkbox id={`${uid}-a`} label="Aktif" checked={form.isActive} onChange={(x) => setForm({ ...form, isActive: x.target.checked })} />
        <Button type="submit" className="w-full">
          Simpan
        </Button>
      </form>
    </Modal>
  );
}

function DeviceSelect({ id, label, options, value, onChange }: { id: string; label: string; options: Record<string, string>; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} htmlFor={id}>
      <select id={id} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={value} onChange={(x) => onChange(x.target.value)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </Field>
  );
}
