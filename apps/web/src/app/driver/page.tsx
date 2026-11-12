import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DriverApp } from './driver';

export const metadata: Metadata = { title: 'Halaman sopir' };

/** Phone layout without the sidebar (spec m6 D10). Suspense: the client reads the clock & device state. */
export default function Page() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-muted">Memuat…</p>}>
      <DriverApp />
    </Suspense>
  );
}
