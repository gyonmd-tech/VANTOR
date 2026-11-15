import { describe, expect, it } from 'vitest';
import { P } from './permissions';
import { landingAfterLogin, workspaceOfPath, workspacesFor } from './workspaces';

describe('ruang kerja (ADR-032)', () => {
  it('dibuka oleh izin', () => {
    expect(workspacesFor([P.posSale.create]).map((w) => w.id)).toEqual(['kasir']);
    expect(workspacesFor([P.stock.view, P.posSale.create]).map((w) => w.id)).toEqual(['kasir']); // a cashier may look up stock
    expect(workspacesFor([P.transfer.manage, P.purchaseOrder.view]).map((w) => w.id)).toEqual(['gudang', 'purchasing']);
    expect(workspacesFor([])).toEqual([]);
  });

  it('halaman ikut ruang kerjanya (awalan terpanjang)', () => {
    expect(workspaceOfPath('/distribution/pick-lists/abc')).toBe('gudang');
    expect(workspaceOfPath('/distribution/trips')).toBe('distribusi');
    expect(workspaceOfPath('/account')).toBeNull();
  });

  it('tujuan setelah masuk', () => {
    const multi = [P.transfer.manage, P.purchaseOrder.view];
    expect(landingAfterLogin({ next: '/purchasing/orders/x', permissions: multi, lastWorkspace: null, openLast: false })).toBe('/purchasing/orders/x');
    expect(landingAfterLogin({ next: '//evil.example', permissions: multi, lastWorkspace: null, openLast: false })).toBe('/start');
    expect(landingAfterLogin({ next: null, permissions: [P.posSale.create], lastWorkspace: null, openLast: false })).toBe('/pos');
    expect(landingAfterLogin({ next: null, permissions: multi, lastWorkspace: 'purchasing', openLast: true })).toBe('/purchasing/orders');
    expect(landingAfterLogin({ next: null, permissions: multi, lastWorkspace: 'purchasing', openLast: false })).toBe('/start');
    // A last workspace no longer allowed → picker.
    expect(landingAfterLogin({ next: null, permissions: multi, lastWorkspace: 'keuangan', openLast: true })).toBe('/start');
  });
});
