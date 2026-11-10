import type { Metadata } from 'next';

export const metadata: Metadata = { title: { default: 'Inventory', template: '%s · Inventory · Vantor ERP' } };

/** Sections live in the sidebar (Inventory group, design system v1 revisi 1). */
export default function InventoryLayout({ children }: LayoutProps<'/inventory'>) {
  return <div className="min-w-0 space-y-4">{children}</div>;
}
