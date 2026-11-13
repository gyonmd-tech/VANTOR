import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Register } from './register';

export const metadata: Metadata = { title: 'Kasir' };

/** Full-screen register without the sidebar (spec m7 P3). Suspense: the client reads the device & clock. */
export default function Page() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-muted">Memuat kasir…</p>}>
      <Register />
    </Suspense>
  );
}
