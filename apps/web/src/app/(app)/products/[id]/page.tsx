import type { Metadata } from 'next';
import { Suspense } from 'react';
import { EditProduct } from './edit-product';

export const metadata: Metadata = { title: 'Ubah produk' };

export default function EditProductPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Memuat…</p>}>
      <EditProduct />
    </Suspense>
  );
}
