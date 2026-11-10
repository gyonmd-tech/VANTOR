'use client';

import { PRODUCT_PERMISSIONS } from '@vantor/contracts';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { SearchInput } from '@/components/kit';
import { Dropdown } from '@/components/dropdown';
import { useCan } from '@/features/auth/use-me';
import { useProducts } from '@/features/products/api';
import { formatRupiah } from '@/lib/format';

const PAGE_SIZE = 20;

/** List state lives in the URL (?q=&page=&status=), so it survives reloads and can be shared. */
export function ProductList() {
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const status = (params.get('status') ?? '') as '' | 'true' | 'false';
  const [search, setSearch] = useState(q);
  const canCreate = useCan(PRODUCT_PERMISSIONS.create);

  // Update the URL with the native History API (Next.js syncs it into useSearchParams). Unlike
  // router.replace, it does not start a navigation, so a debounced search firing late can never
  // cancel a click the user already made (e.g. opening a product right after typing).
  const setParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    window.history.replaceState(null, '', qs ? `${pathname}?${qs}` : pathname);
  };

  // Debounced search: update the URL 300 ms after typing stops. A click anywhere in the list
  // cancels a pending update, so it cannot interrupt the navigation the user just started
  // (found by E2E: type a code, click the result → the late URL update cancelled the navigation).
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPendingSearch = () => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
  };
  useEffect(() => {
    if (search === q) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      setParams({ q: search, page: '' });
    }, 300);
    return cancelPendingSearch;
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
        <SearchInput
          label="Cari produk"
          placeholder="Cari kode, nama, atau barcode…"
          className="max-w-sm flex-1 basis-60"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Dropdown
          label="Status"
          variant="filter"
          prefix="Status"
          value={status}
          onChange={(v) => setParams({ status: v, page: '' })}
          options={[
            { value: '', label: 'Semua' },
            { value: 'true', label: 'Aktif' },
            { value: 'false', label: 'Nonaktif' },
          ]}
        />
      </div>

      {error ? <Alert>{error.message}</Alert> : null}

      <Card className="overflow-x-auto">
        {/* Capture phase: runs before the Link's own click handler starts navigating. */}
        <div onClickCapture={cancelPendingSearch}>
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
                  <td className="px-4 py-2.5 text-muted">{p.category.name}</td>
                  <td className="px-4 py-2.5">{p.baseUom}</td>
                  <td className="tabular px-4 py-2.5 text-right">{p.retailPrice ? formatRupiah(p.retailPrice) : <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-2.5">
                    {p.isActive ? <Badge tone="success">Aktif</Badge> : <Badge>Nonaktif</Badge>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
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
