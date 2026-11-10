import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OrderDetail } from './order-detail';

export const metadata: Metadata = { title: 'Purchase order' };

export default function OrderDetailPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <OrderDetail />
    </Suspense>
  );
}
