import type { Metadata } from 'next';
import { Suspense } from 'react';
import { InventoryNav } from './inventory-nav';

export const metadata: Metadata = { title: { default: 'Inventory', template: '%s · Inventory · Vantor ERP' } };

export default function InventoryLayout({ children }: LayoutProps<'/inventory'>) {
  return (
    <div className="space-y-4">
      <Suspense fallback={<div className="h-9" />}>
        <InventoryNav />
      </Suspense>
      <div className="min-w-0 space-y-4">{children}</div>
    </div>
  );
}
