import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Invoices } from './invoices';

export const metadata: Metadata = { title: 'Faktur penjualan' };

/** Suspense: the client reads today's date / the URL, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Invoices />
    </Suspense>
  );
}
