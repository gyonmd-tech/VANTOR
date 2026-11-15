import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Start } from './start';

export const metadata: Metadata = { title: 'Pilih ruang kerja' };

/** ADR-032: after signing in, people with several workspaces choose where to work. */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <Start />
    </Suspense>
  );
}
