import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CountDetail } from './count-detail';

export const metadata: Metadata = { title: 'Stock opname' };

export default function CountDetailPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <CountDetail />
    </Suspense>
  );
}
