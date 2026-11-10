'use client';

import type { Paginated, ProductDto } from '@vantor/contracts';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { scanCode } from './api';

export type PickedProduct = {
  id: string;
  code: string;
  name: string;
  baseUom: string;
  /** Unit suggested by the scan (the barcode's unit) or the base unit. */
  uomCode: string;
  uoms: { uomCode: string; factor: string }[];
  trackBatch: boolean;
};

const fromProduct = (p: ProductDto): PickedProduct => ({
  id: p.id,
  code: p.code,
  name: p.name,
  baseUom: p.baseUom,
  uomCode: p.baseUom,
  uoms: p.uoms.map((u) => ({ uomCode: u.uomCode, factor: u.factorToBase })),
  trackBatch: p.trackBatch,
});

/**
 * Product search for stock documents. Typing searches by code/name; pressing Enter (what a
 * barcode scanner sends) resolves the barcode directly, including its unit (e.g. the DUS barcode).
 */
export function ProductPicker({ id, onPick, placeholder, autoFocus }: { id: string; onPick: (p: PickedProduct) => void; placeholder?: string; autoFocus?: boolean }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<ProductDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const searching = text.trim().length >= 2;

  useEffect(() => {
    if (!searching) return;
    const t = setTimeout(() => {
      api<Paginated<ProductDto>>('/products', { query: { q: text, pageSize: 8, isActive: 'true' } })
        .then((r) => setFound(r.data))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [text, searching]);

  const pick = (p: PickedProduct) => {
    onPick(p);
    setText('');
    setFound([]);
    setError(null);
    ref.current?.focus();
  };

  return (
    <div className="space-y-1">
      <Input
        id={id}
        ref={ref}
        autoFocus={autoFocus}
        autoComplete="off"
        inputMode="search"
        placeholder={placeholder ?? 'Scan barcode atau ketik kode/nama…'}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onKeyDown={async (e) => {
          if (e.key !== 'Enter' || !text.trim()) return;
          e.preventDefault();
          try {
            const r = await scanCode(text.trim());
            pick({ ...r.product, uomCode: r.uomCode, uoms: r.uoms, trackBatch: r.trackBatch });
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Barcode tidak dikenal');
          }
        }}
      />
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
      {searching && found.length ? (
        <ul className="max-h-60 overflow-y-auto rounded-card border border-border bg-surface p-1" aria-label="Hasil pencarian produk">
          {found.map((p) => (
            <li key={p.id}>
              <button type="button" className="w-full rounded-[10px] px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={() => pick(fromProduct(p))}>
                <span className="font-mono text-xs text-muted">{p.code}</span> {p.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
