import type { Metadata } from 'next';
import { NewProduct } from './new-product';

export const metadata: Metadata = { title: 'Tambah produk' };

export default function NewProductPage() {
  return <NewProduct />;
}
