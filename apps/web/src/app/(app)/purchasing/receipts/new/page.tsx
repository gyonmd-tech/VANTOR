import type { Metadata } from 'next';
import { Suspense } from 'react';
import { NewReceipt } from './new-receipt';

export const metadata: Metadata = { title: 'Terima barang' };

export default function NewReceiptPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <NewReceipt />
    </Suspense>
  );
}
