import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SalesAnalytics } from './view';

export const metadata: Metadata = { title: 'Analitik · Penjualan' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <SalesAnalytics />
    </Suspense>
  );
}
