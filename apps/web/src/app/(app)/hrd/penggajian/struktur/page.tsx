import type { Metadata } from 'next';
import { PayrollSettingsView } from '@/features/payroll/pages/settings';

export const metadata: Metadata = { title: 'Struktur gaji & tarif' };

export default function Page() {
  return <PayrollSettingsView />;
}
