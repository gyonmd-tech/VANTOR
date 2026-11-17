import type { Metadata } from 'next';
import { AjukanView } from '@/features/hr/pages/absensi/ajukan';

export const metadata: Metadata = { title: 'Ajukan' };

export default function Page() {
  return <AjukanView />;
}
