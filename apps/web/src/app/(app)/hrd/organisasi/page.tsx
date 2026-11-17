import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Organisasi' };

export default function Page() {
  return <ComingSoon title="Organisasi" task="F3" items={['Bagan organisasi yang bisa diklik', 'Jabatan dan kursi kosong per unit', 'Atasan dan cakupannya']} />;
}
