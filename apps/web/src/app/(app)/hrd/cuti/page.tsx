import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Cuti & lembur' };

export default function Page() {
  return <ComingSoon title="Cuti & lembur" task="F5" items={['Menerima atau menolak pengajuan', 'Kalender cuti tim', 'Buku saldo cuti per karyawan']} />;
}
