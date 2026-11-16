import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DeliveryAnalytics } from './view';

export const metadata: Metadata = { title: 'Analitik · Pengiriman' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <DeliveryAnalytics />
    </Suspense>
  );
}
