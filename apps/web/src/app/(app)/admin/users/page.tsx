import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Users } from './users';

export const metadata: Metadata = { title: 'Pengguna' };

export default function UsersPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <Users />
    </Suspense>
  );
}
