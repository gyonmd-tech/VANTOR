import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Payments } from './payments';

export const metadata: Metadata = { title: 'Pembayaran supplier' };

/** Suspense: the client reads today's date / the URL, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Payments />
    </Suspense>
  );
}
