import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PayrollSettingsView } from '@/features/payroll/pages/settings';

export const metadata: Metadata = { title: 'Struktur gaji & tarif' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <PayrollSettingsView />
    </Suspense>
  );
}
