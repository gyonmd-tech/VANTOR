/** Display names of the seeded roles (docs/foundation/02 §5). Unknown codes show as-is. */
export const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Admin IT',
  DIRECTOR: 'Direktur',
  OPS_MANAGER: 'Manajer Operasional',
  SALES_MANAGER: 'Manajer Penjualan',
  FINANCE_MANAGER: 'Manajer Keuangan',
  ACCOUNTANT: 'Akuntan',
  SALES_ADMIN: 'Admin Sales',
  SALESMAN: 'Salesman',
  FINANCE_STAFF: 'Staf Keuangan',
  PURCHASING_STAFF: 'Staff Purchasing',
  WAREHOUSE_HEAD: 'Kepala Gudang',
  STORE_HEAD: 'Kepala Toko',
  CASHIER: 'Kasir',
  DISPATCHER: 'Dispatcher',
  DRIVER: 'Sopir',
  MANAJER_HRD: 'Manajer HRD',
  STAF_HRD: 'Staf HRD',
  ATASAN: 'Atasan',
  KARYAWAN: 'Karyawan',
};

export const roleLabel = (codes: string[]) => codes.map((c) => ROLE_LABELS[c] ?? c).join(', ');
