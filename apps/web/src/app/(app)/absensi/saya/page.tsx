import type { Metadata } from 'next';
import { SayaView } from '@/features/hr/pages/absensi/saya';

export const metadata: Metadata = { title: 'Data saya' };

export default function Page() {
  return <SayaView />;
}
