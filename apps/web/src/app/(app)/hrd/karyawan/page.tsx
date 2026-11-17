import type { Metadata } from 'next';
import { Suspense } from 'react';
import { KaryawanView } from '@/features/hr/pages/karyawan/list';

export const metadata: Metadata = { title: 'Karyawan' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <KaryawanView />
    </Suspense>
  );
}
