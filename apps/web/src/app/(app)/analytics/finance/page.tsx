import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FinanceAnalytics } from './view';

export const metadata: Metadata = { title: 'Analitik · Piutang & kas' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <FinanceAnalytics />
    </Suspense>
  );
}
