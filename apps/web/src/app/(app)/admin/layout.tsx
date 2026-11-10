import type { Metadata } from 'next';

export const metadata: Metadata = { title: { default: 'Administrasi', template: '%s · Administrasi · Vantor ERP' } };

/** Sections live in the sidebar (Administrasi group, design system v1 revisi 1). */
export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return <div className="min-w-0 space-y-4">{children}</div>;
}
