import type { Metadata } from 'next';
import { Organization } from './organization';

export const metadata: Metadata = { title: 'Organisasi' };

export default function OrganizationPage() {
  return <Organization />;
}
