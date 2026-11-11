'use client';

import { P, PROMO_KINDS, type PromotionDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { DataTable, Modal, Notice, PageHeader } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { ProductPicker, type PickedProduct } from '@/features/inventory/product-picker';
import { salesKeys, usePromotions } from '@/features/sales/api';
import { day } from '@/features/sales/ui';
import { api, ApiError } from '@/lib/api';

/** Promotions (ADR-021): applied automatically to sales orders (and POS in M7). */
export function Promotions() {
  const [editing, setEditing] = useState<PromotionDto | 'new' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canManage = useCan(P.promo.manage);
  const { data, isLoading, error } = usePromotions();
  const today = todayJakarta();
  return (
    <>
      <PageHeader title="Promo" description="Beli N gratis M atau diskon % per produk/kategori, dengan periode berlaku. Diterapkan otomatis di sales order — satu promo terbaik per baris, tidak bertumpuk." actions={canManage ? <Button onClick={() => setEditing('new')}>+ Promo</Button> : null} />
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<PromotionDto>
        rows={data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada promo."
        columns={[
          { key: 'c', header: 'Kode', render: (r) => (canManage ? <button type="button" onClick={() => setEditing(r)} className="font-mono text-xs font-medium text-primary hover:underline">{r.code}</button> : <span className="font-mono text-xs">{r.code}</span>) },
          { key: 'n', header: 'Promo', render: (r) => <span>{r.name}<span className="block text-xs text-muted">{r.summary}</span></span> },
          { key: 'l', header: 'Daftar harga', render: (r) => r.priceList?.code ?? 'Semua' },
          { key: 'p', header: 'Berlaku', render: (r) => <span className="whitespace-nowrap">{day(r.validFrom)} – {day(r.validTo)}</span> },
          { key: 's', header: 'Status', render: (r) => (!r.isActive ? <Badge tone="neutral">Nonaktif</Badge> : r.validTo < today ? <Badge tone="neutral">Selesai</Badge> : r.validFrom > today ? <Badge tone="info">Terjadwal</Badge> : <Badge tone="success">Berjalan</Badge>) },
        ]}
      />
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Promo baru' : 'Ubah promo'} wide>
        {editing ? <PromoForm current={editing === 'new' ? null : editing} onDone={(p) => { setEditing(null); setMessage(`${p.code} disimpan.`); }} /> : null}
      </Modal>
    </>
  );
}

function PromoForm({ current, onDone }: { current: PromotionDto | null; onDone: (p: PromotionDto) => void }) {
  const uid = useId();
  const today = todayJakarta();
  const [f, setF] = useState({
    code: current?.code ?? '',
    name: current?.name ?? '',
    kind: current?.kind ?? 'BONUS',
    productId: current?.product?.id ?? '',
    productLabel: current?.product ? `${current.product.code} ${current.product.name}` : '',
    buyQty: current ? String(Number(current.buyQty)) : '10',
    buyUom: current?.buyUom ?? '',
    freeQty: current ? String(Number(current.freeQty)) : '1',
    discountPct: current ? String(Number(current.discountPct)) : '',
    minQty: current ? String(Number(current.minQty)) : '',
    validFrom: current?.validFrom ?? today,
    validTo: current?.validTo ?? today,
    isActive: current?.isActive ?? true,
  });
  const [uoms, setUoms] = useState<string[]>(current?.buyUom ? [current.buyUom] : []);
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<PromotionDto>(current ? `/pricing/promotions/${current.id}` : '/pricing/promotions', { method: current ? 'PUT' : 'POST', body }), [salesKeys.all]);
  const pick = (p: PickedProduct) => {
    const list = [p.baseUom, ...p.uoms.map((u) => u.uomCode)].filter((v, i, a) => a.indexOf(v) === i);
    setUoms(list);
    setF({ ...f, productId: p.id, productLabel: `${p.code} ${p.name}`, buyUom: list[list.length - 1]! });
  };
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Kode" htmlFor={`${uid}-c`}><Input id={`${uid}-c`} value={f.code} disabled={!!current} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Nama" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Jenis" htmlFor={`${uid}-k`}><Dropdown id={`${uid}-k`} value={f.kind} onChange={(v) => setF({ ...f, kind: v as 'BONUS' | 'DISCOUNT' })} options={Object.entries(PROMO_KINDS).map(([value, label]) => ({ value, label }))} /></Field>
      </div>
      <Field label="Produk" htmlFor={`${uid}-p`} hint={f.productLabel || undefined}>
        <ProductPicker id={`${uid}-p`} placeholder="Cari produk…" onPick={pick} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Satuan" htmlFor={`${uid}-u`}><Dropdown id={`${uid}-u`} value={f.buyUom} onChange={(v) => setF({ ...f, buyUom: v })} options={uoms.map((u) => ({ value: u, label: u }))} /></Field>
        {f.kind === 'BONUS' ? (
          <>
            <Field label="Beli" htmlFor={`${uid}-b`}><Input id={`${uid}-b`} inputMode="decimal" className="text-right" value={f.buyQty} onChange={(e) => setF({ ...f, buyQty: e.target.value })} /></Field>
            <Field label="Gratis" htmlFor={`${uid}-g`}><Input id={`${uid}-g`} inputMode="decimal" className="text-right" value={f.freeQty} onChange={(e) => setF({ ...f, freeQty: e.target.value })} /></Field>
          </>
        ) : (
          <>
            <Field label="Diskon %" htmlFor={`${uid}-d`}><Input id={`${uid}-d`} inputMode="decimal" className="text-right" value={f.discountPct} onChange={(e) => setF({ ...f, discountPct: e.target.value })} /></Field>
            <Field label="Qty minimum" htmlFor={`${uid}-m`}><Input id={`${uid}-m`} inputMode="decimal" className="text-right" value={f.minQty} onChange={(e) => setF({ ...f, minQty: e.target.value })} /></Field>
          </>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Mulai" htmlFor={`${uid}-f`}><DateInput id={`${uid}-f`} value={f.validFrom} onChange={(v) => setF({ ...f, validFrom: v })} /></Field>
        <Field label="Sampai" htmlFor={`${uid}-t`}><DateInput id={`${uid}-t`} value={f.validTo} onChange={(v) => setF({ ...f, validTo: v })} /></Field>
        <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Aktif</label>
      </div>
      <Button
        disabled={save.isPending || !f.productId}
        onClick={async () => {
          setErr(null);
          try {
            onDone(await save.mutateAsync({ code: f.code, name: f.name, kind: f.kind, productId: f.productId, buyQty: f.kind === 'BONUS' ? f.buyQty : '0', buyUom: f.buyUom, freeQty: f.kind === 'BONUS' ? f.freeQty : '0', freeUom: f.buyUom, discountPct: f.kind === 'DISCOUNT' ? f.discountPct : '0', minQty: f.kind === 'DISCOUNT' ? f.minQty : '0', validFrom: f.validFrom, validTo: f.validTo, isActive: f.isActive }));
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
          }
        }}
      >
        Simpan promo
      </Button>
    </div>
  );
}
