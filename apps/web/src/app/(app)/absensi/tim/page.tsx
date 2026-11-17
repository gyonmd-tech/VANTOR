import type { Metadata } from 'next';
import { TimView } from '@/features/hr/pages/absensi/tim';

export const metadata: Metadata = { title: 'Tim saya' };

export default function Page() {
  return <TimView />;
}
