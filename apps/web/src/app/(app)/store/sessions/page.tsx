import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Sessions } from './sessions';

export const metadata: Metadata = { title: 'Sesi kasir' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Sessions />
    </Suspense>
  );
}
