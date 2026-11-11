import type { Metadata } from 'next';
import { Suspense } from 'react';
import { InvoicePrint } from './invoice-print';

export const metadata: Metadata = { title: 'Cetak faktur' };

/** Suspense: the client reads today's date / the URL, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <InvoicePrint />
    </Suspense>
  );
}
