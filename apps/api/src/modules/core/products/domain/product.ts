import { DomainError, Money } from '@sinergi/domain-kit';
import type { CreateProductDto, UpdateProductDto } from '@sinergi/contracts';

/** Product as the domain sees it. Money is a value object, never a float. */
export type Product = {
  id: string;
  companyId: string;
  code: string;
  name: string;
  category: string;
  baseUom: string;
  barcode: string | null;
  retailPrice: Money;
  trackBatch: boolean;
  isActive: boolean;
  version: number;
};

type Changes = Record<string, { from: unknown; to: unknown }>;
const EDITABLE = ['name', 'category', 'barcode', 'retailPrice', 'trackBatch', 'isActive'] as const;

export function createProduct(id: string, companyId: string, dto: CreateProductDto): Product {
  const retailPrice = Money.of(dto.retailPrice);
  assertPrice(retailPrice);
  return {
    id,
    companyId,
    code: dto.code,
    name: dto.name,
    category: dto.category,
    baseUom: dto.baseUom,
    barcode: dto.barcode ?? null,
    retailPrice,
    trackBatch: dto.trackBatch,
    isActive: true,
    version: 1,
  };
}

/**
 * Apply an edit with optimistic locking. Returns the new state and a field-level diff for audit/events.
 * `code` and `baseUom` are not editable (CORE-R02); the contract already omits them.
 */
export function updateProduct(
  current: Product,
  patch: UpdateProductDto,
): { next: Product; changes: Changes } {
  if (patch.version !== current.version) {
    throw new DomainError(
      'CORE_PRODUCT_VERSION_CONFLICT',
      'Produk sudah diubah orang lain. Muat ulang lalu ulangi perubahan.',
      { expected: current.version, received: patch.version },
    );
  }
  const next: Product = { ...current, version: current.version + 1 };
  const changes: Changes = {};

  for (const field of EDITABLE) {
    const raw = patch[field];
    if (raw === undefined) continue;
    const value = field === 'retailPrice' ? Money.of(raw as string) : field === 'barcode' ? (raw ?? null) : raw;
    const before = current[field];
    const same = before instanceof Money ? before.equals(value as Money) : before === value;
    if (same) continue;
    changes[field] = { from: before instanceof Money ? before.toString() : before, to: value instanceof Money ? value.toString() : value };
    (next as Record<string, unknown>)[field] = value;
  }

  assertPrice(next.retailPrice);
  if (Object.keys(changes).length === 0) return { next: current, changes };
  return { next, changes };
}

function assertPrice(p: Money): void {
  if (p.isNegative()) throw new DomainError('CORE_PRODUCT_INVALID_PRICE', 'Harga tidak boleh negatif.');
}
