import type { Metadata } from 'next';
import { OfficeView } from '@/features/office/office-view';

export const metadata: Metadata = { title: 'Kantor 3D' };

export default function Page() {
  return <OfficeView />;
}
