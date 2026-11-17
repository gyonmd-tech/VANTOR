import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Jadwal saya' };

export default function Page() {
  return <ComingSoon title="Jadwal saya" task="F7" items={['Strip 7 hari', 'Detail shift dan rekan yang masuk bareng']} />;
}
