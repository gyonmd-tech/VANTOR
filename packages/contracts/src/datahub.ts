import { z } from 'zod';

/** Entities the Data Hub can import/export (ADR-011). Modules add theirs here. */
export const DATAHUB_ENTITIES = {
  products: 'Produk (satuan & barcode)',
  partners: 'Mitra (pelanggan & supplier)',
  addresses: 'Alamat mitra',
  prices: 'Daftar harga',
  stocks: 'Stok awal',
  reorder: 'Titik pesan ulang (min/max)',
  employees: 'Karyawan (HRD)',
} as const;
export type DataHubEntity = keyof typeof DATAHUB_ENTITIES;
export const dataHubEntitySchema = z.enum(Object.keys(DATAHUB_ENTITIES) as [DataHubEntity, ...DataHubEntity[]]);

export const IMPORT_LIMITS = { maxBytes: 5 * 1024 * 1024, maxRows: 5000 } as const;

export type ImportAction = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';

export type ImportColumnDto = { key: string; header: string; required: boolean; example: string; note?: string };
export type DataHubEntityDto = { key: DataHubEntity; label: string; columns: ImportColumnDto[] };

export type ImportRowResultDto = {
  rowNo: number; // spreadsheet row number (header = 1)
  key: string; // human key, e.g. product code
  action: ImportAction;
  errors: string[];
  changes?: Record<string, { from: unknown; to: unknown }>;
};

export type ImportSummaryDto = { total: number; create: number; update: number; unchanged: number; error: number; notes?: string[] };

export type ImportPreviewDto = {
  jobId: string;
  entity: DataHubEntity;
  fileName: string;
  status: 'PREVIEWED' | 'COMMITTED' | 'FAILED';
  summary: ImportSummaryDto;
  /** All ERROR rows plus up to 500 other rows. */
  rows: ImportRowResultDto[];
  canCommit: boolean;
};

export type ImportJobDto = {
  id: string;
  entity: DataHubEntity;
  fileName: string;
  status: 'PREVIEWED' | 'COMMITTED' | 'FAILED';
  summary: ImportSummaryDto;
  createdBy: string;
  createdAt: string;
  committedAt: string | null;
};

export const exportQuerySchema = z.object({ format: z.enum(['xlsx', 'csv']).default('xlsx') });
export type ExportQuery = z.output<typeof exportQuerySchema>;
