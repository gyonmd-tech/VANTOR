import type { Metadata } from 'next';
import { PayrollHomeView } from '@/features/payroll/pages/home';

export const metadata: Metadata = { title: 'Penggajian' };

export default function Page() {
  return <PayrollHomeView />;
}
