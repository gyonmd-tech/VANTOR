import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PayrollReportsView } from '@/features/payroll/pages/reports';

export const metadata: Metadata = { title: 'Laporan penggajian' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <PayrollReportsView />
    </Suspense>
  );
}
