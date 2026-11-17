import type { Metadata } from 'next';
import { AbsenView } from '@/features/hr/pages/absensi/absen';

export const metadata: Metadata = { title: 'Absen' };

export default function Page() {
  return <AbsenView />;
}
