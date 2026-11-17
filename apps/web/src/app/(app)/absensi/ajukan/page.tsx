import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Ajukan' };

export default function Page() {
  return <ComingSoon title="Ajukan" task="F8" items={['Cuti & izin dengan kalender', 'Lembur, tukar shift, koreksi absen']} />;
}
