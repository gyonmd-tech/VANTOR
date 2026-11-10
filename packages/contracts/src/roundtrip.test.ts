import { describe, expect, it } from 'vitest';
import {
  addressInputSchema,
  approvalRuleInputSchema,
  barcodeInputSchema,
  branchInputSchema,
  catalogItemInputSchema,
  createProductSchema,
  createRoleSchema,
  createAdjustmentSchema,
  createCountSchema,
  createTransferSchema,
  createUserSchema,
  partnerInputSchema,
  priceItemInputSchema,
  receiveTransferSchema,
  reorderRuleInputSchema,
  productUomInputSchema,
  testApprovalSchema,
  updateProductSchema,
} from './index';

/**
 * The web app parses forms with these schemas and sends the OUTPUT; the API parses it AGAIN.
 * So every schema must accept its own output (found by E2E: '' → null was rejected by the API).
 */
describe('schemas accept their own output (client → API round-trip)', () => {
  it.each([
    ['branch', branchInputSchema, { code: 'tk-x', name: 'Toko X', kind: 'STORE', address: '', phone: '' }],
    ['role', createRoleSchema, { code: 'sales_x', name: 'Sales X', description: '' }],
    ['rule', approvalRuleInputSchema, { docType: 'PO', level: '1', approverRoleId: '0190a0a0-0000-7000-8000-000000000000', minAmount: '', branchId: '' }],
    ['test approval', testApprovalSchema, { amount: '1000', description: 'uji' }],
    ['product', createProductSchema, { code: 'p-1', name: 'Produk', categoryId: '0190a0a0-0000-7000-8000-000000000000', brandId: '', baseUom: 'pcs', retailPrice: '', barcode: '' }],
    ['product with price', createProductSchema, { code: 'p-1', name: 'Produk', categoryId: '0190a0a0-0000-7000-8000-000000000000', baseUom: 'PCS', retailPrice: '3500', barcode: '8991000000017' }],
    ['product update', updateProductSchema, { name: 'Baru', brandId: '', version: 2 }],
    ['uom', productUomInputSchema, { uomCode: 'dus', factorToBase: '48' }],
    ['barcode', barcodeInputSchema, { code: '8991000000024', uomCode: 'DUS' }],
    ['category', catalogItemInputSchema, { code: 'mi-instan', name: 'Mi Instan' }],
    ['partner', partnerInputSchema, { code: 'c-1', name: 'Warung Bu Sri', isCustomer: true, phone: '', email: '', npwp: '', customer: { customerClass: 'WARUNG', priceListId: '', creditLimit: '5000000', paymentTermDays: '14' } }],
    ['address', addressInputSchema, { label: 'Toko', address: 'Jl. Raya Bekasi 10', city: '', recipient: '' }],
    ['price', priceItemInputSchema, { priceListId: '0190a0a0-0000-7000-8000-000000000000', productId: '0190a0a0-0000-7000-8000-000000000000', uomCode: 'pcs', branchId: '', price: '3500', validFrom: '2026-12-01' }],
    ['user', createUserSchema, { username: 'Budi.S', fullName: 'Budi', password: 'Rahasia12345', roleIds: ['0190a0a0-0000-7000-8000-000000000000'] }],
    ['transfer', createTransferSchema, { fromWarehouseId: '0190a0a0-0000-7000-8000-000000000000', toWarehouseId: '0190a0a0-0000-7000-8000-000000000001', notes: '', lines: [{ productId: '0190a0a0-0000-7000-8000-000000000000', uomCode: 'dus', qty: 2 }] }],
    ['receive', receiveTransferSchema, { version: 3, locationId: '', notes: '', lines: [{ lineId: '0190a0a0-0000-7000-8000-000000000000', qtyReceived: '20' }] }],
    ['count', createCountSchema, { warehouseId: '0190a0a0-0000-7000-8000-000000000000', locationIds: ['0190a0a0-0000-7000-8000-000000000000'], notes: '' }],
    ['adjustment', createAdjustmentSchema, { warehouseId: '0190a0a0-0000-7000-8000-000000000000', reason: 'RUSAK', notes: 'pecah', lines: [{ productId: '0190a0a0-0000-7000-8000-000000000000', locationId: '0190a0a0-0000-7000-8000-000000000000', batchNo: 'b1', expiryDate: '', qtyBase: '-2' }] }],
    ['reorder', reorderRuleInputSchema, { productId: '0190a0a0-0000-7000-8000-000000000000', warehouseId: '0190a0a0-0000-7000-8000-000000000000', minQty: '10', maxQty: '40' }],
  ])('%s', (_name, schema, input) => {
    const once = (schema as { parse: (v: unknown) => unknown }).parse(input);
    const twice = (schema as { parse: (v: unknown) => unknown }).parse(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
  });
});
