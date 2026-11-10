import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Dashboard } from './dashboard';

export const metadata: Metadata = { title: 'Dashboard' };

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Dashboard />
    </Suspense>
  );
}
