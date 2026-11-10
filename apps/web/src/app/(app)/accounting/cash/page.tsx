import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Cash } from './cash';

export const metadata: Metadata = { title: 'Kas & bank' };

/** Suspense: the client reads today's date / the URL, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Cash />
    </Suspense>
  );
}
