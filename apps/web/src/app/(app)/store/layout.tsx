import type { Metadata } from 'next';

export const metadata: Metadata = { title: { default: 'Toko', template: '%s · Toko · Vantor ERP' } };

/** Store back-office (M7): sections live in the sidebar (Toko group). */
export default function StoreLayout({ children }: LayoutProps<'/store'>) {
  return <div className="min-w-0 space-y-4">{children}</div>;
}
