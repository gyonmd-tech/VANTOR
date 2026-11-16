import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AssistantView } from './view';

export const metadata: Metadata = { title: 'Asisten AI' };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <AssistantView />
    </Suspense>
  );
}
