import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CustomerDisplay } from './customer-display';

export const metadata: Metadata = { title: 'Layar pelanggan' };

/** Customer-facing screen (spec m7c C4/C5). Suspense: the client reads its query & storage. */
export default function Page() {
  return (
    <Suspense fallback={<main className="min-h-dvh bg-primary" />}>
      <CustomerDisplay />
    </Suspense>
  );
}
