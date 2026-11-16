import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StoreAnalytics } from './view';

export const metadata: Metadata = { title: 'Analitik · Toko & kasir' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <StoreAnalytics />
    </Suspense>
  );
}
