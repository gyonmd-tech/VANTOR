import type { Metadata } from 'next';
import { CutiLemburView } from '@/features/hr/pages/cuti';

export const metadata: Metadata = { title: 'Cuti & lembur' };

export default function Page() {
  return <CutiLemburView />;
}
