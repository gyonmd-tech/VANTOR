import type { Metadata } from 'next';
import { RekapView } from '@/features/hr/pages/rekap';

export const metadata: Metadata = { title: 'Rekap & tutup periode' };

export default function Page() {
  return <RekapView />;
}
