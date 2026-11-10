import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Adjustments } from './adjustments';

export const metadata: Metadata = { title: 'Penyesuaian stok' };

export default function AdjustmentsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Adjustments />
    </Suspense>
  );
}
