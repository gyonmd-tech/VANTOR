import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AdminNav } from './admin-nav';

export const metadata: Metadata = { title: { default: 'Administrasi', template: '%s · Administrasi · Vantor ERP' } };

export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return (
    <div className="flex flex-col gap-5 lg:flex-row">
      <Suspense fallback={<div className="lg:w-52" />}>
        <AdminNav />
      </Suspense>
      <div className="min-w-0 flex-1 space-y-4">{children}</div>
    </div>
  );
}
