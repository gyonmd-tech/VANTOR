import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Jadwal shift' };

export default function Page() {
  return <ComingSoon title="Jadwal shift" task="F3" items={['Perencana mingguan dengan kebutuhan staf', 'Shift terbuka dan konflik aturan', 'Staf per jam dan templat shift']} />;
}
