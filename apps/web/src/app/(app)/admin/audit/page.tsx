import type { Metadata } from 'next';
import { AuditLog } from './audit';

export const metadata: Metadata = { title: 'Audit log' };

export default function AuditPage() {
  return <AuditLog />;
}
