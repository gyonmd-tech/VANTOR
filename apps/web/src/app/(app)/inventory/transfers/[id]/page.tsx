import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TransferDetail } from './transfer-detail';

export const metadata: Metadata = { title: 'Detail transfer' };

export default function TransferDetailPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <TransferDetail />
    </Suspense>
  );
}
