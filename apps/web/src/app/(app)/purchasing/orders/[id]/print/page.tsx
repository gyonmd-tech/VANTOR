import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OrderPrint } from './order-print';

export const metadata: Metadata = { title: 'Cetak PO' };

export default function OrderPrintPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <OrderPrint />
    </Suspense>
  );
}
