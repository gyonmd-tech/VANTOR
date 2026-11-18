import type { Metadata } from 'next';
import { RiwayatView } from '@/features/hr/pages/absensi/riwayat';

export const metadata: Metadata = { title: 'Riwayat absen' };

export default function Page() {
  return <RiwayatView />;
}
