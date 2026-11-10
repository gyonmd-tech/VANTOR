import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Coa } from './coa';

export const metadata: Metadata = { title: 'Daftar akun' };

/** Suspense: the client reads today's date / the URL, which must not be fixed at prerender. */
export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Coa />
    </Suspense>
  );
}
