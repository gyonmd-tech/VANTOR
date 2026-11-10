import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ReceiptDetail } from './receipt-detail';

export const metadata: Metadata = { title: 'Penerimaan barang' };

export default function ReceiptDetailPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <ReceiptDetail />
    </Suspense>
  );
}
