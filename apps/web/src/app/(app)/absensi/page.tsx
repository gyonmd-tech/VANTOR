import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Absen' };

export default function Page() {
  return <ComingSoon title="Absen" task="F7" items={['Tombol masuk kerja satu ketukan', 'Di luar lokasi, wajah belum terbaca, tanpa sinyal', 'Shift hari ini dan sisa cuti']} />;
}
