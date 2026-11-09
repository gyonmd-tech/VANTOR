import { describe, expect, it } from 'vitest';
import { approvalRuleInputSchema, branchInputSchema, createProductSchema, createRoleSchema, createUserSchema, testApprovalSchema } from './index';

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
    ['product', createProductSchema, { code: 'p-1', name: 'Produk', category: 'Kat', baseUom: 'PCS', retailPrice: '100', barcode: '' }],
    ['user', createUserSchema, { username: 'Budi.S', fullName: 'Budi', password: 'Rahasia12345', roleIds: ['0190a0a0-0000-7000-8000-000000000000'] }],
  ])('%s', (_name, schema, input) => {
    const once = (schema as { parse: (v: unknown) => unknown }).parse(input);
    const twice = (schema as { parse: (v: unknown) => unknown }).parse(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
  });
});
