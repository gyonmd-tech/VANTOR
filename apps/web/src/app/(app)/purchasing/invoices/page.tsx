import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Invoices } from './invoices';

export const metadata: Metadata = { title: 'Tagihan supplier' };

/** Suspense: the client reads today's date, which must not be fixed at prerender. */
export default function InvoicesPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Invoices />
    </Suspense>
  );
}
