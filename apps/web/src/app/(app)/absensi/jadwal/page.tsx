import type { Metadata } from 'next';
import { JadwalSayaView } from '@/features/hr/pages/absensi/jadwal';

export const metadata: Metadata = { title: 'Jadwal saya' };

export default function Page() {
  return <JadwalSayaView />;
}
