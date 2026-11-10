'use client';

import { P, type CountDto, type CountLineDto } from '@vantor/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Button, Card, Field, Input, Select } from '@/components/ui';
import { Notice, PageHeader, StatCard } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { fetchBatches, invKeys, useCount, type BatchOption } from '@/features/inventory/api';
import { ProductPicker, type PickedProduct } from '@/features/inventory/product-picker';
import { StatusBadge } from '@/features/inventory/ui';
import { api, ApiError } from '@/lib/api';
import { formatDate, formatDateTime, formatQty } from '@/lib/format';

type Entry = { locationId: string; productId: string; batchId: string | null; countedQty: string };

/** Counting screen (phone + scanner): pick the rack, scan, type the counted qty, save (spec C6). */
export function CountDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: c, error, isLoading } = useCount(id);
  const canManage = useCan(P.count.manage);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const enter = useAction((entries: Entry[]) => api<CountDto>(`/inventory/counts/${id}/entries`, { method: 'POST', body: { entries } }), [invKeys.count(id)]);
  const act = useAction((action: 'submit' | 'cancel') => api<CountDto>(`/inventory/counts/${id}/${action}`, { method: 'POST', body: {} }), [invKeys.all]);

  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !c) return <Alert>{error?.message ?? 'Opname tidak ditemukan'}</Alert>;

  const counting = c.status === 'COUNTING' && canManage;
  const uncounted = c.lines.filter((l) => l.countedQty === null);
  const diffs = c.lines.filter((l) => l.countedQty !== null && Number(l.countedQty) !== Number(l.systemQty));
  const save = async (entries: Entry[], done: string) => {
    setMessage(null);
    try {
      await enter.mutateAsync(entries);
      setMessage({ tone: 'success', text: done });
      return true;
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof ApiError ? err.message : 'Gagal menyimpan' });
      return false;
    }
  };
  const run = async (action: 'submit' | 'cancel', done: string) => {
    setMessage(null);
    try {
      await act.mutateAsync(action);
      setMessage({ tone: 'success', text: done });
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof ApiError ? err.message : 'Gagal' });
    }
  };

  return (
    <>
      <PageHeader title={`Opname ${c.docNo}`} description={`${c.warehouse.code} — rak ${c.locations.map((l) => l.code).join(', ')}`} actions={<StatusBadge kind="count" status={c.status} />} />
      <p className="text-sm">
        <Link href="/inventory/counts" className="text-primary hover:underline">
          ← Semua opname
        </Link>
      </p>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <div className="grid grid-cols-3 gap-3">
        <StatCard label="Baris" value={c.lines.length} />
        <StatCard label="Belum dihitung" value={uncounted.length} tone={uncounted.length ? 'warning' : undefined} />
        <StatCard label="Ada selisih" value={diffs.length} tone={diffs.length ? 'danger' : undefined} />
      </div>
      {c.status === 'PENDING_APPROVAL' && c.adjId ? (
        <Card className="p-4 text-sm">
          Selisih diajukan sebagai{' '}
          <Link href={`/inventory/adjustments?open=${c.adjId}`} className="text-primary hover:underline">
            penyesuaian stok
          </Link>
          . Rak tetap terkunci sampai disetujui; bila ditolak, opname kembali ke tahap hitung.
        </Card>
      ) : null}
      {c.status === 'POSTED' ? <Card className="p-4 text-sm">Selesai {formatDateTime(c.postedAt)} — saldo sistem sudah sama dengan hasil hitung dan rak dibuka.</Card> : null}

      {counting ? <ScanPanel c={c} busy={enter.isPending} onSave={(e, msg) => save([e], msg)} /> : null}

      <CountLines c={c} editable={counting} onSave={(e) => save([e], 'Disimpan.')} />

      {counting ? (
        <div className="flex flex-wrap gap-2">
          {uncounted.length ? (
            <Button
              variant="secondary"
              disabled={enter.isPending}
              onClick={() => {
                if (!window.confirm(`Tandai ${uncounted.length} baris yang belum dihitung sebagai 0 (barang tidak ditemukan)?`)) return;
                void save(
                  uncounted.map((l) => ({ locationId: l.location.id, productId: l.product.id, batchId: l.batch?.id ?? null, countedQty: '0' })),
                  'Baris yang belum dihitung ditandai 0.',
                );
              }}
            >
              Sisa = 0
            </Button>
          ) : null}
          <Button disabled={act.isPending || uncounted.length > 0} onClick={() => run('submit', 'Opname diajukan.')}>
            Ajukan hasil opname
          </Button>
          <Button
            variant="ghost"
            className="text-danger"
            disabled={act.isPending}
            onClick={() => {
              if (window.confirm('Batalkan opname dan buka kunci rak? Hasil hitung tidak dipakai.')) void run('cancel', 'Opname dibatalkan, rak dibuka.');
            }}
          >
            Batalkan
          </Button>
        </div>
      ) : null}
    </>
  );
}

function ScanPanel({ c, busy, onSave }: { c: CountDto; busy: boolean; onSave: (e: Entry, msg: string) => Promise<boolean> }) {
  const uid = useId();
  const [locationId, setLocationId] = useState(c.locations[0]?.id ?? '');
  const [product, setProduct] = useState<PickedProduct | null>(null);
  const [uomCode, setUomCode] = useState('');
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [batchId, setBatchId] = useState('');
  const [qty, setQty] = useState('');
  const needsBatch = !!product?.trackBatch && !c.warehouse.isStore;
  const factor = Number(product?.uoms.find((u) => u.uomCode === uomCode)?.factor ?? 1);
  const existing = product ? c.lines.find((l) => l.location.id === locationId && l.product.id === product.id && (needsBatch ? l.batch?.id === batchId : true)) : undefined;

  const pick = async (p: PickedProduct) => {
    setProduct(p);
    setUomCode(p.uomCode);
    setQty('');
    setBatchId('');
    setBatches([]);
    if (p.trackBatch && !c.warehouse.isStore) {
      const list = await fetchBatches(p.id, c.warehouse.id).catch(() => []);
      // Batches on this rack first, then others of the product.
      const uniq = [...new Map(list.map((b) => [b.id, b])).values()];
      setBatches(uniq);
      const here = list.find((b) => b.locationId === locationId);
      setBatchId(here?.id ?? uniq[0]?.id ?? '');
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <Field label="Rak" htmlFor={`${uid}-rack`}>
          <Select id={`${uid}-rack`} className="h-11 text-base" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            {c.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.code}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Scan / cari produk" htmlFor={`${uid}-scan`}>
          <ProductPicker id={`${uid}-scan`} autoFocus onPick={(p) => void pick(p)} />
        </Field>
      </div>
      {product ? (
        <form
          className="space-y-3 rounded-md border border-border p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const base = Number(qty.replace(',', '.')) * factor;
            if (!Number.isFinite(base) || base < 0 || qty.trim() === '') return;
            const ok = await onSave(
              { locationId, productId: product.id, batchId: needsBatch ? batchId || null : null, countedQty: String(Math.round(base * 10_000) / 10_000) },
              `${product.code}: ${base} ${product.baseUom} tersimpan.`,
            );
            if (ok) {
              setProduct(null);
              setQty('');
            }
          }}
        >
          <p className="text-sm font-medium">
            <span className="font-mono text-xs text-muted">{product.code}</span> {product.name}
            {existing?.countedQty ? <span className="ml-2 text-xs text-muted">(sudah dihitung {formatQty(existing.countedQty)} — akan diganti)</span> : null}
          </p>
          {needsBatch ? (
            <Field label="Batch" htmlFor={`${uid}-batch`}>
              <Select id={`${uid}-batch`} className="h-11 text-base" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                {batches.length === 0 ? <option value="">Tidak ada batch tercatat</option> : null}
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchNo}
                    {b.expiryDate ? ` · ED ${formatDate(`${b.expiryDate}T00:00:00+07:00`)}` : ''}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Jumlah dihitung" htmlFor={`${uid}-qty`}>
              <Input id={`${uid}-qty`} autoFocus inputMode="decimal" className="h-11 w-32 text-right text-base tabular" value={qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
            <Select aria-label="Satuan hitung" className="h-11 w-24" value={uomCode} onChange={(e) => setUomCode(e.target.value)}>
              {product.uoms.map((u) => (
                <option key={u.uomCode} value={u.uomCode}>
                  {u.uomCode}
                </option>
              ))}
            </Select>
            <Button type="submit" className="h-11" disabled={busy || (needsBatch && !batchId)}>
              Simpan hitungan
            </Button>
          </div>
          {factor !== 1 && qty ? <p className="text-xs text-muted">= {Number(qty.replace(',', '.')) * factor} {product.baseUom}</p> : null}
        </form>
      ) : null}
    </Card>
  );
}

function CountLines({ c, editable, onSave }: { c: CountDto; editable: boolean; onSave: (e: Entry) => Promise<boolean> }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const byRack = c.locations.map((loc) => ({ loc, lines: c.lines.filter((l) => l.location.id === loc.id) }));
  const save = async (l: CountLineDto) => {
    const v = draft[l.id];
    if (v === undefined || v.trim() === '') return;
    if (await onSave({ locationId: l.location.id, productId: l.product.id, batchId: l.batch?.id ?? null, countedQty: v.replace(',', '.') })) {
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== l.id)));
    }
  };
  return (
    <div className="space-y-4">
      {byRack.map(({ loc, lines }) => (
        <section key={loc.id} aria-label={`Rak ${loc.code}`} className="space-y-1">
          <h2 className="font-mono text-sm font-semibold">{loc.code}</h2>
          {lines.length === 0 ? (
            <p className="text-sm text-muted">Sistem mencatat rak ini kosong. Scan barang bila ada.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
              {lines.map((l) => {
                const diff = l.countedQty === null ? null : Number(l.countedQty) - Number(l.systemQty);
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
                      {l.batch ? <span className="block text-xs text-muted">Batch {l.batch.batchNo}</span> : null}
                    </span>
                    <span className="tabular w-24 text-right text-xs text-muted">sistem {formatQty(l.systemQty)}</span>
                    {editable ? (
                      <Input
                        aria-label={`Hitungan ${l.product.code} ${l.batch?.batchNo ?? ''}`.trim()}
                        inputMode="decimal"
                        className="w-24 text-right tabular"
                        placeholder={l.countedQty === null ? 'hitung' : undefined}
                        value={draft[l.id] ?? (l.countedQty === null ? '' : String(Number(l.countedQty)))}
                        onChange={(e) => setDraft({ ...draft, [l.id]: e.target.value })}
                        onBlur={() => void save(l)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void save(l);
                        }}
                      />
                    ) : (
                      <span className="tabular w-24 text-right">{formatQty(l.countedQty)}</span>
                    )}
                    <span className={`tabular w-16 text-right text-xs ${diff ? 'font-semibold text-danger' : 'text-muted'}`}>
                      {diff === null ? '' : diff === 0 ? 'cocok' : `${diff > 0 ? '+' : ''}${formatQty(String(diff))}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
