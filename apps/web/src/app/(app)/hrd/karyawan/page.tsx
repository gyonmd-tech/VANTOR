import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Karyawan' };

export default function Page() {
  return <ComingSoon title="Karyawan" task="F2" items={['Tabel karyawan dengan tampilan tersimpan, filter, dan aksi massal', 'Panel data karyawan di kanan', 'Karyawan baru: 7 langkah dengan draf otomatis', 'Kolom tambahan dan penyamaran data sensitif']} />;
}
