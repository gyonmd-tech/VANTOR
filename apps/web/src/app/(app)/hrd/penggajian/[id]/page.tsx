import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RunPage } from './run-page';

export const metadata: Metadata = { title: 'Siklus penggajian' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <RunPage />
    </Suspense>
  );
}
