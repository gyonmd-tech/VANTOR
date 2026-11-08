'use client';

import { PRODUCT_PERMISSIONS } from '@sinergi/contracts';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Input, Select } from '@/components/ui';
import { useCan } from '@/features/auth/use-me';
import { useProducts } from '@/features/products/api';
import { formatRupiah } from '@/lib/format';

const PAGE_SIZE = 20;

/** List state lives in the URL (?q=&page=&status=), so it survives reloads and can be shared. */
export function ProductList() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const status = (params.get('status') ?? '') as '' | 'true' | 'false';
  const [search, setSearch] = useState(q);
  const canCreate = useCan(PRODUCT_PERMISSIONS.create);

  const setParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`${pathname}?${next.toString()}`);
  };

  // Debounced search: update the URL 300 ms after typing stops.
  useEffect(() => {
    if (search === q) return;
    const t = setTimeout(() => setParams({ q: search, page: '' }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const { data, isLoading, error, isFetching } = useProducts({
    q: q || undefined,
    page,
    pageSize: PAGE_SIZE,
    isActive: status || undefined,
  });
  const totalPages = data ? Math.max(1, Math.ceil(data.meta.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Produk</h1>
          <p className="text-sm text-muted">Master produk yang dipakai semua modul.</p>
        </div>
        {canCreate ? (
          <Link href="/products/new">
            <Button>+ Tambah produk</Button>
          </Link>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          aria-label="Cari produk"
          placeholder="Cari kode, nama, atau barcode…"
          className="max-w-sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select aria-label="Status" className="w-40" value={status} onChange={(e) => setParams({ status: e.target.value, page: '' })}>
          <option value="">Semua status</option>
          <option value="true">Aktif</option>
          <option value="false">Nonaktif</option>
        </Select>
      </div>

      {error ? <Alert>{error.message}</Alert> : null}

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Kode</th>
              <th className="px-4 py-2.5 font-medium">Nama</th>
              <th className="px-4 py-2.5 font-medium">Kategori</th>
              <th className="px-4 py-2.5 font-medium">Satuan</th>
              <th className="px-4 py-2.5 text-right font-medium">Harga retail</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className={isFetching && !isLoading ? 'opacity-60' : undefined}>
            {isLoading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  Memuat…
                </td>
              </tr>
            ) : data && data.data.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  {q || status ? 'Tidak ada produk yang cocok dengan filter.' : 'Belum ada produk. Tambahkan produk pertama.'}
                </td>
              </tr>
            ) : (
              data?.data.map((p) => (
                <tr key={p.id} className="border-b border-border last:border-0 hover:bg-background">
                  <td className="px-4 py-2.5 font-mono text-xs">
                    <Link href={`/products/${p.id}`} className="text-primary hover:underline">
                      {p.code}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5">{p.name}</td>
                  <td className="px-4 py-2.5 text-muted">{p.category}</td>
                  <td className="px-4 py-2.5">{p.baseUom}</td>
                  <td className="tabular px-4 py-2.5 text-right">{formatRupiah(p.retailPrice)}</td>
                  <td className="px-4 py-2.5">
                    {p.isActive ? <Badge tone="success">Aktif</Badge> : <Badge>Nonaktif</Badge>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      {data && data.meta.total > 0 ? (
        <div className="flex items-center justify-between text-sm text-muted">
          <span>
            {data.meta.total} produk · halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setParams({ page: String(page - 1) })}>
              Sebelumnya
            </Button>
            <Button variant="secondary" disabled={page >= totalPages} onClick={() => setParams({ page: String(page + 1) })}>
              Berikutnya
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
