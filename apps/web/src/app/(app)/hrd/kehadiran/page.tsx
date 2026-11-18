import type { Metadata } from 'next';
import { KehadiranView } from '@/features/hr/pages/kehadiran';

export const metadata: Metadata = { title: 'Kehadiran' };

export default function Page() {
  return <KehadiranView />;
}
