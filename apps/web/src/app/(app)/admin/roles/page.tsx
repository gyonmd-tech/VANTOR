import type { Metadata } from 'next';
import { Roles } from './roles';

export const metadata: Metadata = { title: 'Peran & izin' };

export default function RolesPage() {
  return <Roles />;
}
