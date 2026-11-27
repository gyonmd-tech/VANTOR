'use client';

import { useParams } from 'next/navigation';
import { PayrollRunView } from '@/features/payroll/pages/run';

export function RunPage() {
  const { id } = useParams<{ id: string }>();
  return <PayrollRunView id={id} />;
}
