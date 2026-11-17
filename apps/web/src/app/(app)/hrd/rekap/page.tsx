import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Rekap & tutup periode' };

export default function Page() {
  return <ComingSoon title="Rekap & tutup periode" task="F4" items={['Matriks karyawan × tanggal', 'Masalah yang harus selesai sebelum dikunci', 'Kunci periode dan kirim ke penggajian']} />;
}
