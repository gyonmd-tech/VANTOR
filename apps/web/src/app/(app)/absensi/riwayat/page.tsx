import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Riwayat absen' };

export default function Page() {
  return <ComingSoon title="Riwayat absen" task="F7" items={['Ringkasan bulan ini', 'Koreksi lupa absen']} />;
}
