import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Pengaturan HRD' };

export default function Page() {
  return <ComingSoon title="Pengaturan HRD" task="F6" items={['Jenis cuti, aturan absen, kalender libur', 'Shift, lembur, alur persetujuan', 'Kolom tambahan, mesin absensi, akses data sensitif']} />;
}
