import type { Metadata } from 'next';
import { MulaiView } from '@/features/hr/pages/mulai';

export const metadata: Metadata = { title: 'Mulai HRD' };

export default function Page() {
  return <MulaiView />;
}
