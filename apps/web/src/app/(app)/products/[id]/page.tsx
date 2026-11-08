'use client';

import { useParams, useRouter } from 'next/navigation';
import { Alert } from '@/components/ui';
import { ProductForm } from '@/features/products/product-form';
import { useProduct, useUpdateProduct } from '@/features/products/api';
import { formatDate } from '@/lib/format';

export default function EditProductPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, isLoading, error } = useProduct(id);
  const update = useUpdateProduct(id);

  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !data) return <Alert>{error?.message ?? 'Produk tidak ditemukan.'}</Alert>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">{data.name}</h1>
        <p className="text-sm text-muted">
          {data.code} · versi {data.version} · diubah {formatDate(data.updatedAt)}
        </p>
      </div>
      <ProductForm
        key={data.version}
        initial={data}
        submitLabel="Simpan perubahan"
        onSubmit={async (v) => {
          // Code and base UoM are immutable, so only editable fields are sent. `version` enables
          // optimistic locking: a stale edit gets 409 instead of silently overwriting.
          await update.mutateAsync({
            name: v.name,
            category: v.category,
            barcode: v.barcode,
            retailPrice: v.retailPrice,
            trackBatch: v.trackBatch,
            version: data.version,
          });
          router.push('/products');
        }}
      />
    </div>
  );
}
