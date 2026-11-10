import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StockList } from './stock-list';

export const metadata: Metadata = { title: 'Stok' };

export default function InventoryPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <StockList />
    </Suspense>
  );
}
