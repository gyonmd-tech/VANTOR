import type { Metadata } from 'next';
import { MySlipView } from '@/features/payroll/pages/my-slip';

export const metadata: Metadata = { title: 'Slip gaji' };

export default function Page() {
  return <MySlipView />;
}
