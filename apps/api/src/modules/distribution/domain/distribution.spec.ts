import { describe, expect, it } from 'vitest';
import {
  assertCod,
  assertReason,
  assertStopPending,
  assertTripAction,
  cashPosition,
  decodeImage,
  deliveryStopStatus,
  expenseNeedsApproval,
  lineLoad,
  loadCheck,
  pickListStatus,
  pickupStopStatus,
  settle,
  sortPickLines,
  splitShort,
  sumLoad,
  validateSwap,
  type SwapCheck,
} from './distribution.js';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return null;
};

describe('pick list', () => {
  it('urut kode rak, lalu produk, lalu batch', () => {
    const out = sortPickLines([
      { locationCode: 'B-01-01', productCode: 'A', batchNo: null },
      { locationCode: 'A-01-02', productCode: 'Z', batchNo: 'B2' },
      { locationCode: 'A-01-02', productCode: 'Z', batchNo: 'B1' },
      { locationCode: 'A-01-01', productCode: 'M', batchNo: null },
    ]);
    expect(out.map((l) => `${l.locationCode}/${l.productCode}/${l.batchNo ?? '-'}`)).toEqual(['A-01-01/M/-', 'A-01-02/Z/B1', 'A-01-02/Z/B2', 'B-01-01/A/-']);
  });

  it('status dari baris: OPEN → PICKING → PICKED (kurang dihitung selesai)', () => {
    expect(pickListStatus([{ status: 'PENDING' }, { status: 'PENDING' }])).toBe('OPEN');
    expect(pickListStatus([{ status: 'PICKED' }, { status: 'PENDING' }])).toBe('PICKING');
    expect(pickListStatus([{ status: 'PICKED' }, { status: 'SHORT' }])).toBe('PICKED');
  });

  const ok: SwapCheck = { sameProduct: true, sameWarehouse: true, locationType: 'STORAGE', locationActive: true, expiryDate: '2027-01-10', deliveryDate: '2026-11-12', availableBase: '24', qtyBase: '24', reason: 'Dus penyok' };
  it('DST-R02: ganti batch/rak', () => {
    expect(code(() => validateSwap(ok))).toBeNull();
    expect(code(() => validateSwap({ ...ok, reason: ' ' }))).toBe('DST_SWAP_REASON_REQUIRED');
    expect(code(() => validateSwap({ ...ok, sameProduct: false }))).toBe('DST_SWAP_INVALID');
    expect(code(() => validateSwap({ ...ok, sameWarehouse: false }))).toBe('DST_SWAP_INVALID');
    expect(code(() => validateSwap({ ...ok, locationType: 'QUARANTINE' }))).toBe('DST_SWAP_INVALID');
    expect(code(() => validateSwap({ ...ok, expiryDate: '2026-11-11' }))).toBe('DST_SWAP_EXPIRED');
    expect(code(() => validateSwap({ ...ok, expiryDate: '2026-11-12' }))).toBeNull(); // ED on the delivery day is still fine
    expect(code(() => validateSwap({ ...ok, expiryDate: null }))).toBeNull();
    expect(code(() => validateSwap({ ...ok, availableBase: '23.9999' }))).toBe('DST_SWAP_INSUFFICIENT');
  });

  it('kurang: diambil 0..<rencana, sisanya kurang', () => {
    expect(splitShort('24', '10')).toEqual({ picked: '10.0000', short: '14.0000' });
    expect(splitShort('24', '0')).toEqual({ picked: '0.0000', short: '24.0000' });
    expect(code(() => splitShort('24', '24'))).toBe('DST_SHORT_INVALID');
    expect(code(() => splitShort('24', '-1'))).toBe('DST_SHORT_INVALID');
  });
});

describe('muatan vs kapasitas (DST-R05)', () => {
  it('dus dari satuan kemasan, kg dari berat per satuan dasar', () => {
    expect(lineLoad({ qty: '10', factor: '12', isBaseUom: false, weightKg: '0.250' })).toEqual({ cartons: '10.00', kg: '30.00' });
    expect(lineLoad({ qty: '5', factor: '1', isBaseUom: true, weightKg: '1.5' })).toEqual({ cartons: '0.00', kg: '7.50' });
    expect(sumLoad([{ cartons: '10.00', kg: '30.00' }, { cartons: '0.00', kg: '7.50' }])).toEqual({ cartons: '10.00', kg: '37.50' });
  });

  it('hanya peringatan; kapasitas 0 = belum diisi', () => {
    expect(loadCheck({ cartons: '181', kg: '100' }, { cartons: '180', kg: '1500' })).toEqual({ overCartons: true, overKg: false });
    expect(loadCheck({ cartons: '180', kg: '1500.01' }, { cartons: '180', kg: '1500' })).toEqual({ overCartons: false, overKg: true });
    expect(loadCheck({ cartons: '999', kg: '999' }, { cartons: '0', kg: '0' })).toEqual({ overCartons: false, overKg: false });
  });
});

describe('mesin status trip & drop', () => {
  it('trip: PLANNED → DEPARTED → RETURNED → SETTLED', () => {
    expect(code(() => assertTripAction('PLANNED', 'depart'))).toBeNull();
    expect(code(() => assertTripAction('PLANNED', 'cancel'))).toBeNull();
    expect(code(() => assertTripAction('DEPARTED', 'depart'))).toBe('DST_TRIP_STATE_CONFLICT');
    expect(code(() => assertTripAction('DEPARTED', 'confirmStop'))).toBeNull();
    expect(code(() => assertTripAction('RETURNED', 'confirmStop'))).toBe('DST_TRIP_STATE_CONFLICT');
    expect(code(() => assertTripAction('RETURNED', 'expense'))).toBeNull();
    expect(code(() => assertTripAction('DEPARTED', 'settle'))).toBe('DST_TRIP_STATE_CONFLICT');
    expect(code(() => assertTripAction('RETURNED', 'settle'))).toBeNull();
    expect(code(() => assertTripAction('SETTLED', 'expense'))).toBe('DST_TRIP_STATE_CONFLICT');
    expect(code(() => assertTripAction('DEPARTED', 'cancel'))).toBe('DST_TRIP_STATE_CONFLICT');
  });

  it('drop hanya sekali dikonfirmasi', () => {
    expect(code(() => assertStopPending('PENDING'))).toBeNull();
    expect(code(() => assertStopPending('DONE'))).toBe('DST_STOP_STATE_CONFLICT');
  });

  it('hasil drop DO dari qty diterima', () => {
    expect(deliveryStopStatus([{ qty: '10', qtyAccepted: '10' }, { qty: '1', qtyAccepted: '1' }])).toBe('DONE');
    expect(deliveryStopStatus([{ qty: '10', qtyAccepted: '9' }, { qty: '1', qtyAccepted: '1' }])).toBe('PARTIAL');
    expect(deliveryStopStatus([{ qty: '10', qtyAccepted: '0' }])).toBe('REJECTED');
    expect(code(() => deliveryStopStatus([{ qty: '10', qtyAccepted: '11' }]))).toBe('DST_ACCEPTED_INVALID');
  });

  it('jemput: ada yang dijemput → selesai, kosong → gagal; transfer selalu diserahkan', () => {
    expect(pickupStopStatus('RETURN_PICKUP', [{ qty: '2' }])).toBe('DONE');
    expect(pickupStopStatus('PO_PICKUP', [{ qty: '0' }])).toBe('FAILED');
    expect(pickupStopStatus('TRANSFER', [])).toBe('DONE');
  });

  it('DST-R06: sebagian/ditolak/gagal wajib alasan', () => {
    expect(code(() => assertReason('DONE', null))).toBeNull();
    expect(code(() => assertReason('PARTIAL', null))).toBe('DST_REASON_REQUIRED');
    expect(code(() => assertReason('REJECTED', 'Toko tutup'))).toBeNull();
  });

  it('DST-R07: COD diterima ⇔ dibayar', () => {
    expect(code(() => assertCod({ cod: true, status: 'DONE', hasPayment: true }))).toBeNull();
    expect(code(() => assertCod({ cod: true, status: 'PARTIAL', hasPayment: false }))).toBe('DST_COD_PAYMENT_REQUIRED');
    expect(code(() => assertCod({ cod: true, status: 'REJECTED', hasPayment: false }))).toBeNull();
    expect(code(() => assertCod({ cod: true, status: 'REJECTED', hasPayment: true }))).toBe('DST_PAYMENT_WITHOUT_GOODS');
    expect(code(() => assertCod({ cod: false, status: 'DONE', hasPayment: false }))).toBeNull();
    expect(code(() => assertCod({ cod: false, status: 'DONE', hasPayment: true }))).toBe('DST_PAYMENT_NOT_COD');
  });
});

describe('biaya & tutup trip (DST-R10, DST-R11)', () => {
  it('approval untuk biaya ≥ batas', () => {
    expect(expenseNeedsApproval('499999.99', 500000)).toBe(false);
    expect(expenseNeedsApproval('500000', 500000)).toBe(true);
  });

  const pos = cashPosition({
    cashAdvance: '300000',
    expenses: [
      { amount: '150000', status: 'APPROVED' },
      { amount: '25000', status: 'APPROVED' },
      { amount: '600000', status: 'REJECTED' },
    ],
    collections: [
      { method: 'CASH', amount: '465134.40' },
      { method: 'GIRO', amount: '1000000' },
    ],
  });

  it('wajib setor = uang jalan − biaya sah + tagihan tunai; biaya ditolak tidak mengurangi; giro terpisah', () => {
    expect(pos).toEqual({ cashAdvance: '300000.00', expenseApproved: '175000.00', expensePending: '0.00', expenseRejected: '600000.00', cashCollected: '465134.40', giroCollected: '1000000.00', expectedDeposit: '590134.40' });
  });

  it('selisih wajib alasan; kurang → piutang karyawan, lebih → pendapatan lain', () => {
    expect(settle(pos, '590134.40', null)).toEqual({ difference: '0.00', shortage: '0.00', excess: '0.00', reimburse: '0.00' });
    expect(code(() => settle(pos, '580000', null))).toBe('DST_SETTLE_REASON_REQUIRED');
    expect(settle(pos, '580134.40', 'Uang kembalian kurang')).toEqual({ difference: '-10000.00', shortage: '10000.00', excess: '0.00', reimburse: '0.00' });
    expect(settle(pos, '591000', 'Pembulatan pelanggan')).toEqual({ difference: '865.60', shortage: '0.00', excess: '865.60', reimburse: '0.00' });
  });

  it('biaya sah melebihi uang jalan + tagihan: tidak ada setoran, kantor mengganti sopir', () => {
    const over = cashPosition({ cashAdvance: '100000', expenses: [{ amount: '130000', status: 'APPROVED' }], collections: [] });
    expect(over.expectedDeposit).toBe('-30000.00');
    expect(settle(over, '0', null)).toEqual({ difference: '0.00', shortage: '0.00', excess: '0.00', reimburse: '30000.00' });
  });

  it('biaya yang masih menunggu approval menahan penutupan', () => {
    const waiting = cashPosition({ cashAdvance: '100000', expenses: [{ amount: '700000', status: 'PENDING_APPROVAL' }], collections: [] });
    expect(code(() => settle(waiting, '100000', null))).toBe('DST_EXPENSE_PENDING');
  });
});

describe('bukti gambar', () => {
  const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
  it('magic bytes harus cocok dengan jenisnya, ukuran dibatasi', () => {
    expect(decodeImage(jpeg, 100).mime).toBe('image/jpeg');
    expect(code(() => decodeImage(jpeg, 3))).toBe('DST_IMAGE_TOO_LARGE');
    expect(code(() => decodeImage(jpeg.replace('image/jpeg', 'image/png'), 100))).toBe('DST_IMAGE_INVALID');
    expect(code(() => decodeImage('data:text/html;base64,PGI+', 100))).toBe('DST_IMAGE_INVALID');
  });
});
