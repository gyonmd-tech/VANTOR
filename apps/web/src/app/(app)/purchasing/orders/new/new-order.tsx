'use client';

import { PageHeader } from '@/components/kit';
import { OrderEditor } from '@/features/purchasing/order-editor';

export function NewOrder() {
  return (
    <>
      <PageHeader title="PO baru" description="Pilih supplier dulu: harga & diskon dari pembelian terakhir ke supplier itu terisi otomatis." />
      <OrderEditor order={null} />
    </>
  );
}
