import { REPORT_GROUPS, type MappingKey, type ReportGroup } from '@vantor/contracts';

/**
 * Default chart of accounts for a trading distributor (SAK EP), spec m4 C2 / foundation/06 §5.
 * Headers (postable = false) group the leaves; only leaves receive journal lines (ACC-R06).
 */
export type CoaRow = { code: string; name: string; group: ReportGroup; postable: boolean; parent?: string };

const H = (code: string, name: string, group: ReportGroup, parent?: string): CoaRow => ({ code, name, group, postable: false, parent });
const L = (code: string, name: string, group: ReportGroup, parent: string): CoaRow => ({ code, name, group, postable: true, parent });

export const DEFAULT_COA: CoaRow[] = [
  H('1-1000', 'Aset Lancar', 'CURRENT_ASSET'),
  H('1-1100', 'Kas', 'CURRENT_ASSET', '1-1000'),
  L('1-1100.01', 'Kas Kantor Pusat', 'CURRENT_ASSET', '1-1100'),
  L('1-1100.02', 'Kas Toko Bekasi Kota', 'CURRENT_ASSET', '1-1100'),
  L('1-1100.03', 'Kas Toko Cibitung', 'CURRENT_ASSET', '1-1100'),
  L('1-1100.04', 'Kas Toko Tambun', 'CURRENT_ASSET', '1-1100'),
  L('1-1150', 'Kas Dalam Perjalanan Kasir', 'CURRENT_ASSET', '1-1000'),
  H('1-1160', 'Kas Salesman', 'CURRENT_ASSET', '1-1000'),
  H('1-1200', 'Bank', 'CURRENT_ASSET', '1-1000'),
  L('1-1200.01', 'Bank BCA Operasional', 'CURRENT_ASSET', '1-1200'),
  L('1-1200.02', 'Bank Mandiri Operasional', 'CURRENT_ASSET', '1-1200'),
  L('1-1250', 'Giro Diterima', 'CURRENT_ASSET', '1-1000'),
  L('1-1300', 'Piutang Usaha', 'CURRENT_ASSET', '1-1000'),
  L('1-1350', 'Piutang EDC/QRIS', 'CURRENT_ASSET', '1-1000'),
  L('1-1400', 'Persediaan Barang Dagang', 'CURRENT_ASSET', '1-1000'),
  L('1-1500', 'PPN Masukan', 'CURRENT_ASSET', '1-1000'),
  L('1-1600', 'Uang Muka Pembelian', 'CURRENT_ASSET', '1-1000'),
  L('1-1700', 'Biaya Dibayar di Muka', 'CURRENT_ASSET', '1-1000'),
  H('1-2000', 'Aset Tidak Lancar', 'FIXED_ASSET'),
  L('1-2100', 'Tanah', 'FIXED_ASSET', '1-2000'),
  L('1-2200', 'Bangunan', 'FIXED_ASSET', '1-2000'),
  L('1-2300', 'Kendaraan', 'FIXED_ASSET', '1-2000'),
  L('1-2400', 'Peralatan Kantor & Gudang', 'FIXED_ASSET', '1-2000'),
  L('1-2900', 'Akumulasi Penyusutan', 'FIXED_ASSET', '1-2000'),
  H('2-1000', 'Kewajiban Jangka Pendek', 'CURRENT_LIABILITY'),
  L('2-1100', 'Utang Usaha', 'CURRENT_LIABILITY', '2-1000'),
  L('2-1150', 'Utang Belum Ditagih (GRNI)', 'CURRENT_LIABILITY', '2-1000'),
  L('2-1200', 'Utang Gaji', 'CURRENT_LIABILITY', '2-1000'),
  L('2-1300', 'PPN Keluaran', 'CURRENT_LIABILITY', '2-1000'),
  L('2-1400', 'Utang Pajak Lainnya', 'CURRENT_LIABILITY', '2-1000'),
  L('2-1500', 'Biaya Masih Harus Dibayar', 'CURRENT_LIABILITY', '2-1000'),
  H('2-2000', 'Kewajiban Jangka Panjang', 'LONG_LIABILITY'),
  L('2-2100', 'Utang Bank', 'LONG_LIABILITY', '2-2000'),
  H('3-0000', 'Ekuitas', 'EQUITY'),
  L('3-1000', 'Modal Disetor', 'EQUITY', '3-0000'),
  L('3-1100', 'Ekuitas Saldo Awal', 'EQUITY', '3-0000'),
  L('3-2000', 'Laba Ditahan', 'EQUITY', '3-0000'),
  H('4-0000', 'Pendapatan Usaha', 'REVENUE'),
  L('4-1100', 'Penjualan Grosir', 'REVENUE', '4-0000'),
  L('4-1200', 'Penjualan Retail', 'REVENUE', '4-0000'),
  L('4-1900', 'Retur & Potongan Penjualan', 'REVENUE', '4-0000'),
  H('5-0000', 'Harga Pokok Penjualan', 'COGS'),
  L('5-1000', 'Harga Pokok Penjualan', 'COGS', '5-0000'),
  L('5-1100', 'Selisih Harga Beli', 'COGS', '5-0000'),
  L('5-1200', 'Potongan Pembelian', 'COGS', '5-0000'),
  H('6-0000', 'Beban Operasional', 'OPEX'),
  L('6-1100', 'Beban Gaji & Tunjangan', 'OPEX', '6-0000'),
  L('6-1200', 'Beban Sewa', 'OPEX', '6-0000'),
  L('6-1300', 'Beban Listrik, Air & Telepon', 'OPEX', '6-0000'),
  L('6-1400', 'Beban BBM & Transportasi', 'OPEX', '6-0000'),
  L('6-1500', 'Beban Pemeliharaan Kendaraan', 'OPEX', '6-0000'),
  L('6-1600', 'Beban ATK & Perlengkapan', 'OPEX', '6-0000'),
  L('6-1700', 'Beban Pemasaran', 'OPEX', '6-0000'),
  L('6-1800', 'Beban Penyusutan', 'OPEX', '6-0000'),
  L('6-9100', 'Beban Selisih Persediaan', 'OPEX', '6-0000'),
  L('6-9200', 'Beban Selisih Kas', 'OPEX', '6-0000'),
  H('7-0000', 'Pendapatan Lain-lain', 'OTHER_INCOME'),
  L('7-1100', 'Pendapatan Bunga Bank', 'OTHER_INCOME', '7-0000'),
  L('7-1900', 'Pendapatan Lain-lain', 'OTHER_INCOME', '7-0000'),
  H('8-0000', 'Beban Lain-lain', 'OTHER_EXPENSE'),
  L('8-1100', 'Beban Administrasi Bank', 'OTHER_EXPENSE', '8-0000'),
  L('8-1900', 'Beban Lain-lain', 'OTHER_EXPENSE', '8-0000'),
];

export const DEFAULT_MAPPINGS: Record<MappingKey, string> = {
  INVENTORY: '1-1400',
  GRNI: '2-1150',
  AP: '2-1100',
  VAT_IN: '1-1500',
  PRICE_VARIANCE: '5-1100',
  STOCK_VARIANCE: '6-9100',
  OPENING_EQUITY: '3-1100',
  BANK_FEE: '8-1100',
  PURCHASE_DISCOUNT: '5-1200',
  RETAINED_EARNINGS: '3-2000',
  AR: '1-1300',
  SALES_WHOLESALE: '4-1100',
  SALES_RETURN: '4-1900',
  VAT_OUT: '2-1300',
  COGS: '5-1000',
  CASH_VARIANCE: '6-9200',
};

/** Default cash & bank accounts: [code, name, kind, branch code, GL code, bank]. */
export const DEFAULT_CASH_ACCOUNTS: [code: string, name: string, kind: 'CASH' | 'BANK' | 'GIRO', branch: string, gl: string, bank: string | null][] = [
  ['GIRO', 'Giro Diterima (belum cair)', 'GIRO', 'HO', '1-1250', null],
  ['KAS-HO', 'Kas Kantor Pusat', 'CASH', 'HO', '1-1100.01', null],
  ['KAS-BKS', 'Kas Toko Bekasi Kota', 'CASH', 'TK-BKS', '1-1100.02', null],
  ['KAS-CBT', 'Kas Toko Cibitung', 'CASH', 'TK-CBT', '1-1100.03', null],
  ['KAS-TMB', 'Kas Toko Tambun', 'CASH', 'TK-TMB', '1-1100.04', null],
  ['BCA-OPS', 'BCA Operasional', 'BANK', 'HO', '1-1200.01', 'BCA'],
  ['MDR-OPS', 'Mandiri Operasional', 'BANK', 'HO', '1-1200.02', 'Mandiri'],
];

export const typeOfGroup = (g: ReportGroup) => REPORT_GROUPS[g].type;
