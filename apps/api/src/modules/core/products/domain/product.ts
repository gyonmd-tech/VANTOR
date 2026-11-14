import { DomainError, Quantity } from '@vantor/domain-kit';
import type { CreateProductDto, UpdateProductDto } from '@vantor/contracts';

/** Product as the domain sees it (prices live in the pricing module, ADR-012). */
export type Product = {
  id: string;
  companyId: string;
  code: string;
  name: string;
  categoryId: string;
  brandId: string | null;
  baseUom: string;
  trackBatch: boolean;
  soldByWeight: boolean;
  isActive: boolean;
  version: number;
};

type Changes = Record<string, { from: unknown; to: unknown }>;
const EDITABLE = ['name', 'categoryId', 'brandId', 'trackBatch', 'soldByWeight', 'isActive'] as const;

export function createProduct(id: string, companyId: string, dto: CreateProductDto): Product {
  return {
    id,
    companyId,
    code: dto.code,
    name: dto.name,
    categoryId: dto.categoryId,
    brandId: dto.brandId,
    baseUom: dto.baseUom,
    trackBatch: dto.trackBatch,
    soldByWeight: dto.soldByWeight,
    isActive: true,
    version: 1,
  };
}

/**
 * Apply an edit with optimistic locking. Returns the new state and a field diff for audit/events.
 * `code` and `baseUom` are not editable (CORE-R02); the contract already omits them.
 */
export function updateProduct(current: Product, patch: UpdateProductDto): { next: Product; changes: Changes } {
  if (patch.version !== current.version) {
    throw new DomainError('CORE_PRODUCT_VERSION_CONFLICT', 'Produk sudah diubah orang lain. Muat ulang lalu ulangi perubahan.', {
      expected: current.version,
      received: patch.version,
    });
  }
  const changes: Changes = {};
  const next: Product = { ...current };
  for (const field of EDITABLE) {
    const value = patch[field];
    if (value === undefined || value === current[field]) continue;
    changes[field] = { from: current[field], to: value };
    (next as Record<string, unknown>)[field] = value;
  }
  if (Object.keys(changes).length === 0) return { next: current, changes };
  return { next: { ...next, version: current.version + 1 }, changes };
}

// ─── Units (CORE-R03, CORE-R17) ─────────────────────────────────────────

export type Uom = { uomCode: string; factorToBase: string; isBase: boolean; isPurchaseDefault: boolean; isSalesDefault: boolean };

/** Validate the full unit set of a product. Returns the normalized list. */
export function validateUoms(baseUom: string, uoms: Uom[]): Uom[] {
  const base = uoms.filter((u) => u.isBase);
  if (base.length !== 1 || base[0]!.uomCode !== baseUom) {
    throw new DomainError('CORE_UOM_BASE_INVALID', `Satuan dasar harus tepat satu, yaitu ${baseUom}.`);
  }
  if (!Quantity.of(base[0]!.factorToBase).equals(1)) throw new DomainError('CORE_UOM_BASE_INVALID', 'Faktor satuan dasar harus 1.');
  const seen = new Set<string>();
  for (const u of uoms) {
    if (seen.has(u.uomCode)) throw new DomainError('CORE_DUPLICATE_UOM', `Satuan ${u.uomCode} ganda.`);
    seen.add(u.uomCode);
    if (!u.isBase && !Quantity.of(u.factorToBase).greaterThan(1)) {
      throw new DomainError('CORE_UOM_FACTOR_INVALID', `Faktor ${u.uomCode} harus lebih dari 1.`);
    }
  }
  // Exactly one default per purpose; fall back to the base unit.
  for (const flag of ['isPurchaseDefault', 'isSalesDefault'] as const) {
    const marked = uoms.filter((u) => u[flag]);
    if (marked.length !== 1) {
      const keep = marked.at(-1)?.uomCode ?? baseUom;
      for (const u of uoms) u[flag] = u.uomCode === keep;
    }
  }
  return uoms;
}
