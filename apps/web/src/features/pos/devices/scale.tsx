'use client';

import type { PosCatalogItem, ScaleKind } from '@vantor/contracts';
import { parseScaleLine } from '@vantor/pos-core';
import { useEffect, useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Modal } from '@/components/kit';
import { formatRupiah } from '@/lib/format';
import { simulator } from './simulator';
import { serialPort, type SerialPort } from './web-devices';

export type Weighed = { qty: string; uom: string; source: 'SCALE' | 'MANUAL' };

/** The unit a weighed item is priced in: KG when the product has it, else its base unit. */
export const weightUom = (p: PosCatalogItem) => (p.uoms.some((u) => u.code === 'KG') ? 'KG' : p.baseUom);

/** Read lines from a serial scale until `stop()`; each parsed reading goes to `onReading`. */
async function readSerial(port: SerialPort, onReading: (kg: number, stable: boolean) => void, stopped: () => boolean) {
  const reader = port.readable?.getReader();
  if (!reader) throw new Error('Timbangan tidak bisa dibaca');
  const dec = new TextDecoder();
  let buf = '';
  try {
    while (!stopped()) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split(/\r?\n|\r/);
      buf = lines.pop() ?? '';
      for (const l of lines) {
        const r = parseScaleLine(l);
        if (r) onReading(r.kg, r.stable);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Weigh panel (spec m7c C7): the scale's reading (serial or simulator) is used once stable; without
 * a scale, the weight is typed and marked MANUAL for the control report (POS-R26).
 */
export function WeighDialog({ product, scale, baudRate, onClose, onWeighed }: { product: PosCatalogItem | null; scale: ScaleKind; baudRate: number; onClose: () => void; onWeighed: (w: Weighed) => void }) {
  const uid = useId();
  const [kg, setKg] = useState(0);
  const [stable, setStable] = useState(false);
  const [manual, setManual] = useState('');
  const [e, setE] = useState<string | null>(null);
  const [connect, setConnect] = useState(false);
  useEffect(() => {
    if (!product || scale === 'NONE') return;
    let stop = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    if (scale === 'SIMULATOR') {
      timer = setInterval(() => {
        const r = simulator.read();
        setKg(r.kg);
        setStable(r.stable);
      }, 200);
    } else {
      void serialPort('scale', baudRate, false)
        .then((port) => {
          if (!port) return setConnect(true);
          return readSerial(port, (k, s) => (setKg(k), setStable(s)), () => stop);
        })
        .catch((x: unknown) => setE(x instanceof Error ? x.message : 'Timbangan tidak terbaca'));
    }
    return () => {
      stop = true;
      if (timer) clearInterval(timer);
    };
  }, [product, scale, baudRate]);
  if (!product) return null;
  const uom = weightUom(product);
  const price = Number(product.uoms.find((u) => u.code === uom)?.price ?? 0);
  const typed = Number(manual.replace(',', '.'));
  return (
    <Modal open={!!product} onClose={onClose} title={`Timbang — ${product.name}`}>
      <div className="space-y-3">
        {e ? <Alert>{e}</Alert> : null}
        {scale !== 'NONE' ? (
          <div className={`flex items-end justify-between rounded-2xl px-4 py-3 ${stable ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
            <span className="text-sm">{stable ? 'Stabil' : 'Menunggu stabil…'}</span>
            <output aria-label="Berat timbangan" className="tabular text-4xl font-light">
              {kg.toLocaleString('id-ID', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg
            </output>
          </div>
        ) : null}
        {connect ? (
          <Button variant="secondary" onClick={() => void serialPort('scale', baudRate, true).then(() => (setConnect(false), onClose()), (x: unknown) => setE(x instanceof Error ? x.message : 'Gagal'))}>
            Hubungkan timbangan
          </Button>
        ) : null}
        {scale !== 'NONE' ? (
          <Button className="h-14 w-full text-base" disabled={!stable || !(kg > 0)} onClick={() => onWeighed({ qty: kg.toFixed(3), uom, source: 'SCALE' })}>
            Pakai berat · {formatRupiah(String(Math.round(kg * price)))}
          </Button>
        ) : null}
        <Field label={scale === 'NONE' ? 'Berat (kg)' : 'Atau ketik berat (kg) — tercatat manual'} htmlFor={`${uid}-w`}>
          <Input id={`${uid}-w`} inputMode="decimal" placeholder="0,000" value={manual} onChange={(x) => setManual(x.target.value)} />
        </Field>
        <Button variant={scale === 'NONE' ? 'primary' : 'secondary'} className="w-full" disabled={!(typed > 0)} onClick={() => onWeighed({ qty: typed.toFixed(3), uom, source: 'MANUAL' })}>
          Pakai berat ketik · {formatRupiah(String(Math.round((typed || 0) * price)))}
        </Button>
      </div>
    </Modal>
  );
}
