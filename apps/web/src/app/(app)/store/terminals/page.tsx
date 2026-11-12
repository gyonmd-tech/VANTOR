import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Terminals } from './terminals';

export const metadata: Metadata = { title: 'Terminal & pembayaran' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Terminals />
    </Suspense>
  );
}
