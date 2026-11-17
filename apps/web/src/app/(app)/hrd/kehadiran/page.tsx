import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Kehadiran' };

export default function Page() {
  return <ComingSoon title="Kehadiran" task="F4" items={['Papan hari ini dan arus kedatangan', 'Linimasa shift per karyawan', 'Umpan absen langsung dan kesehatan mesin']} />;
}
