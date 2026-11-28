import type { Metadata } from 'next';
import { LoansView } from '@/features/payroll/pages/loans';

export const metadata: Metadata = { title: 'Kasbon & pinjaman' };

export default function Page() {
  return <LoansView />;
}
