import type { Metadata } from 'next';
import { ComingSoon } from '@/features/hr/ui';

export const metadata: Metadata = { title: 'Log akses data' };

export default function Page() {
  return <ComingSoon title="Log akses data" task="F6" items={['Siapa membuka data sensitif', 'Peringatan akses tidak biasa', 'Siapa boleh lihat apa']} />;
}
