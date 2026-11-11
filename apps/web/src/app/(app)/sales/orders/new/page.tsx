import type { Metadata } from 'next';
import { Suspense } from 'react';
import { NewOrder } from './new-order';

export const metadata: Metadata = { title: 'Sales order baru' };

/** Suspense: the client reads today's date / the URL, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <NewOrder />
    </Suspense>
  );
}
