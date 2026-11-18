import type { Metadata } from 'next';
import { OrganisasiView } from '@/features/hr/pages/organisasi';

export const metadata: Metadata = { title: 'Organisasi' };

export default function Page() {
  return <OrganisasiView />;
}
