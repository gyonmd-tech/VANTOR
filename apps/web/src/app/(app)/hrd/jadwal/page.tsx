import type { Metadata } from 'next';
import { JadwalView } from '@/features/hr/pages/jadwal';

export const metadata: Metadata = { title: 'Jadwal shift' };

export default function Page() {
  return <JadwalView />;
}
