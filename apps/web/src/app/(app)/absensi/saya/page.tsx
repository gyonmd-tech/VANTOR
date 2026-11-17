import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Data saya' };

export default function Page() {
  return <ComingSoon title="Data saya" task="F8" items={['Profil dan kelengkapan data', 'Perubahan data yang dicek HR']} />;
}
