import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StockCard } from './stock-card';

export const metadata: Metadata = { title: 'Kartu stok' };

export default function StockCardPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <StockCard />
    </Suspense>
  );
}
