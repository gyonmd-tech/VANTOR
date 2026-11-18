import type { Metadata } from 'next';
import { LogAksesView } from '@/features/hr/pages/log-akses';

export const metadata: Metadata = { title: 'Log akses data' };

export default function Page() {
  return <LogAksesView />;
}
