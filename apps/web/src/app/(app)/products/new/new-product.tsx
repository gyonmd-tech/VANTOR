'use client';

import { useRouter } from 'next/navigation';
import { ProductCreateForm } from '@/features/products/product-form';
import { useCreateProduct } from '@/features/products/api';

export function NewProduct() {
  const router = useRouter();
  const create = useCreateProduct();
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Tambah produk</h1>
      <ProductCreateForm
        onSubmit={async (values) => {
          const p = await create.mutateAsync(values);
          router.push(`/products/${p.id}`); // continue with units, barcodes and prices
        }}
      />
    </div>
  );
}
