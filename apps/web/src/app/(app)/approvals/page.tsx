import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Inbox } from './inbox';

export const metadata: Metadata = { title: 'Approval' };

export default function ApprovalsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Inbox />
    </Suspense>
  );
}
