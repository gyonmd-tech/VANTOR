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

  it('beranda = halaman pertama yang boleh dilihat', () => {
    const home = (perms: string[], id: string) => workspacesFor(perms).find((w) => w.id === id)?.home;
    expect(home([P.analytics.sales, P.analytics.stock], 'analitik')).toBe('/analytics/sales');
    expect(home([P.analytics.stock], 'analitik')).toBe('/analytics/stock');
    expect(home([P.analytics.delivery], 'analitik')).toBe('/analytics/delivery');
    expect(home([P.accReport.view], 'keuangan')).toBe('/accounting/journals');
    expect(home([P.hr.decide], 'hrd')).toBe('/hrd/cuti');
    expect(landingAfterLogin({ next: null, permissions: [P.analytics.finance], lastWorkspace: null, openLast: false })).toBe('/analytics/finance');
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
    // Everyone has Asisten AI (M9b Q5): it never sends a cashier to the picker.
    expect(landingAfterLogin({ next: null, permissions: [P.posSale.create, P.assistant.use], lastWorkspace: null, openLast: false })).toBe('/pos');
    expect(landingAfterLogin({ next: null, permissions: [P.assistant.use], lastWorkspace: null, openLast: false })).toBe('/assistant');
    expect(landingAfterLogin({ next: null, permissions: [], lastWorkspace: null, openLast: false })).toBe('/account');
    // A last workspace no longer allowed → picker.
    expect(landingAfterLogin({ next: null, permissions: multi, lastWorkspace: 'keuangan', openLast: true })).toBe('/start');
  });
});
