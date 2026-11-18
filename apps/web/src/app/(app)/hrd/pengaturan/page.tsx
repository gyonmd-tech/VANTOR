import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PengaturanView } from '@/features/hr/pages/pengaturan';

export const metadata: Metadata = { title: 'Pengaturan HRD' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <PengaturanView />
    </Suspense>
  );
}
