import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StoreMoney } from './money';

export const metadata: Metadata = { title: 'Uang toko' };

/** Suspense: the client reads today's date, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <StoreMoney />
    </Suspense>
  );
}
