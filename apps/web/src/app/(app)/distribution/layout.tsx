import type { Metadata } from 'next';

export const metadata: Metadata = { title: { default: 'Distribusi', template: '%s · Distribusi · Vantor ERP' } };

/** Sections live in the sidebar (Distribusi group). */
export default function DistributionLayout({ children }: LayoutProps<'/distribution'>) {
  return <div className="min-w-0 space-y-4">{children}</div>;
}
