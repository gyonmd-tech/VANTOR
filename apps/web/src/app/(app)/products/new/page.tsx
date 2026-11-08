'use client';

import { useRouter } from 'next/navigation';
import { ProductForm } from '@/features/products/product-form';
import { useCreateProduct } from '@/features/products/api';

export default function NewProductPage() {
  const router = useRouter();
  const create = useCreateProduct();
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Tambah produk</h1>
      <ProductForm
        submitLabel="Simpan produk"
        onSubmit={async (values) => {
          await create.mutateAsync(values);
          router.push('/products');
        }}
      />
    </div>
  );
}
