import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Fleet } from './fleet';

export const metadata: Metadata = { title: 'Armada & kru' };

/** Suspense: the client reads today's date / the URL, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Fleet />
    </Suspense>
  );
}
