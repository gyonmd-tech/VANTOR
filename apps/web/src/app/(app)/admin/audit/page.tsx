import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuditLog } from './audit';

export const metadata: Metadata = { title: 'Audit log' };

/** Suspense: the date range picker reads today's date on the client (Cache Components prerender). */
export default function AuditPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <AuditLog />
    </Suspense>
  );
}
