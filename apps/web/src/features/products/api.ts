'use client';

import type {
  CreateProductInput,
  Paginated,
  ProductDto,
  UpdateProductInput,
} from '@sinergi/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const productKeys = {
  all: ['products'] as const,
  list: (p: ListParams) => ['products', 'list', p] as const,
  detail: (id: string) => ['products', 'detail', id] as const,
};

export type ListParams = { q?: string; page: number; pageSize: number; isActive?: 'true' | 'false' };

export function useProducts(params: ListParams) {
  return useQuery({
    queryKey: productKeys.list(params),
    queryFn: () => api<Paginated<ProductDto>>('/products', { query: params }),
    placeholderData: keepPreviousData,
  });
}

export function useProduct(id: string) {
  return useQuery({ queryKey: productKeys.detail(id), queryFn: () => api<ProductDto>(`/products/${id}`) });
}

export function useCreateProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProductInput) => api<ProductDto>('/products', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: productKeys.all }),
  });
}

export function useUpdateProduct(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProductInput) => api<ProductDto>(`/products/${id}`, { method: 'PATCH', body }),
    onSuccess: (p) => {
      qc.setQueryData(productKeys.detail(id), p);
      return qc.invalidateQueries({ queryKey: ['products', 'list'] });
    },
  });
}
