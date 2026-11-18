import type { Metadata } from 'next';
import { KaryawanBaruView } from '@/features/hr/pages/karyawan/new';

export const metadata: Metadata = { title: 'Karyawan baru' };

export default function Page() {
  return <KaryawanBaruView />;
}
