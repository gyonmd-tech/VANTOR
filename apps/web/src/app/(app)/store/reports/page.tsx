import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StoreReports } from './reports';

export const metadata: Metadata = { title: 'Laporan toko' };

/** Suspense: the client reads today's date, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <StoreReports />
    </Suspense>
  );
}
