import type { Metadata } from 'next';
import { HrdHome } from '@/features/hr/pages/hrd-home';

export const metadata: Metadata = { title: 'Dasbor HRD' };

export default function Page() {
  return <HrdHome />;
}
