import type { Metadata } from 'next';
import { Suspense } from 'react';
import { NewOrder } from './new-order';

export const metadata: Metadata = { title: 'PO baru' };

/** Suspense: the editor defaults the order date to today. */
export default function NewOrderPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <NewOrder />
    </Suspense>
  );
}
