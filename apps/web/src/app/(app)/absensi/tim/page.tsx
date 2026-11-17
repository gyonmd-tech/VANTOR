import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Tim saya' };

export default function Page() {
  return <ComingSoon title="Tim saya" task="F8" items={['Tim hari ini', 'Persetujuan tahap atasan']} />;
}
