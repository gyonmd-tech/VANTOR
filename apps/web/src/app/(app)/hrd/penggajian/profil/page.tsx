import type { Metadata } from 'next';
import { PayProfilesView } from '@/features/payroll/pages/profiles';

export const metadata: Metadata = { title: 'Profil gaji' };

export default function Page() {
  return <PayProfilesView />;
}
