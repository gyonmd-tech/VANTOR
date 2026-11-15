import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StockAnalytics } from './view';

export const metadata: Metadata = { title: 'Analitik · Stok' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <StockAnalytics />
    </Suspense>
  );
}
