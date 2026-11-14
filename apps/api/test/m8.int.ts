/** M8 (ADR-030): the business clock follows `x-sim-date` for the simulator account only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { jakartaDateOf, uuidv7 } from '@vantor/domain-kit';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { InventoryFacade } from '../src/modules/inventory/public/inventory.facade.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>>;
let admin: Agent;
let sim1: Agent;
let sim2: Agent;
const RUN = `S${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Rahasia-Uji-12345';
const SIM_DAY = '2026-03-12';
const ids = { branch: '', wh: '', loc: '', prod: '' };
const post = (a: Agent, url: string, body?: object, simDate?: string) => {
  const r = a.agent.post(url).set('x-csrf-token', a.csrf);
  return (simDate ? r.set('x-sim-date', simDate) : r).send(body ?? {});
};
const adminActor = (): Actor => ({ userId: seeded.adminId, companyId: seeded.companyId, username: 'admin', fullName: 'Admin', roles: ['ADMIN'], roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: uuidv7(), ip: null });
const thisMonth = () => jakartaDateOf(new Date()).slice(0, 7).replace('-', '/');
const pr = (a: Agent, qty: string, simDate?: string) => post(a, '/api/v1/purchasing/requests', { warehouseId: ids.wh, lines: [{ productId: ids.prod, uomCode: 'PCS', qty }] }, simDate).expect(201);

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  ids.branch = (await post(admin, '/api/v1/branches', { code: `DS${RUN}`, name: 'DC Simulasi', kind: 'WAREHOUSE' }).expect(201)).body.id;
  await prisma.userBranchAccess.createMany({ data: [{ userId: seeded.adminId, branchId: ids.branch }], skipDuplicates: true });
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  ids.wh = (await post(admin, '/api/v1/warehouses', { branchId: ids.branch, code: `WS${RUN}`, name: 'Gudang Simulasi' }).expect(201)).body.id;
  ids.loc = (await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'A-01', name: 'A-01', type: 'STORAGE' }).expect(201)).body.id;
  await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'KRT', name: 'KRT', type: 'QUARANTINE' }).expect(201);
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.prod = (await post(admin, '/api/v1/products', { code: `SIM-${RUN}`, name: 'Barang simulasi', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  await prisma.tx((tx) => app.get(InventoryFacade).receive(tx, adminActor(), { warehouseId: ids.wh, locationId: ids.loc, movementType: 'OPENING', sourceType: 'TEST', sourceId: uuidv7(), sourceNo: `OPEN-${RUN}`, lines: [{ productId: ids.prod, qtyBase: '100', unitCost: '1000' }] }));
  // Simulator accounts: a real role (approval rules are role-based) + a role holding only the clock permission.
  const role = await prisma.role.create({ data: { id: uuidv7(), code: `SIM_${RUN}`, name: 'Simulator uji' } });
  await prisma.rolePermission.create({ data: { roleId: role.id, permissionKey: 'core.sim.clock' } });
  for (const n of ['1', '2']) {
    await post(admin, '/api/v1/users', { username: `sim${n}.${RUN.toLowerCase()}`, fullName: `Simulator ${n}`, password: PW, roleIds: [seeded.roleIds.WAREHOUSE_HEAD!, role.id], branchIds: [ids.branch] }).expect(201);
  }
  sim1 = await loginAs(app, `sim1.${RUN.toLowerCase()}`, PW);
  sim2 = await loginAs(app, `sim2.${RUN.toLowerCase()}`, PW);
}, 120_000);
afterAll(async () => app?.close());

describe('jam simulasi (ADR-030, DP-R01)', () => {
  it('ADMIN tidak punya izin jam: header diabaikan', async () => {
    expect(await prisma.rolePermission.findFirst({ where: { roleId: seeded.roleIds.ADMIN!, permissionKey: 'core.sim.clock' } })).toBeNull();
    expect((await pr(admin, '5', SIM_DAY)).body.docNo).toContain(`/${thisMonth()}/`);
  });

  it('akun simulator: nomor dokumen, pergerakan stok, dan jurnal memakai tanggal simulasi', async () => {
    const r = await pr(sim1, '5', SIM_DAY);
    expect(r.body.docNo).toContain('/2026/03/');
    // created_at stays the real time (the audit trail stays honest).
    const row = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(jakartaDateOf(row.createdAt)).toBe(jakartaDateOf(new Date()));

    const adj = await post(sim1, '/api/v1/inventory/adjustments', { warehouseId: ids.wh, reason: 'RUSAK', notes: 'pecah', lines: [{ productId: ids.prod, locationId: ids.loc, qtyBase: '-2' }] }, SIM_DAY).expect(201);
    expect(adj.body.docNo).toContain('/2026/03/');
    const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'ADJ', docId: adj.body.id, status: 'PENDING' } });
    await post(sim2, `/api/v1/approvals/${req.id}/decide`, { decision: 'APPROVE' }, SIM_DAY).expect(200);
    // Posting runs later in the outbox worker — at the business time of the approval event.
    await app.get(OutboxService).processBatch();
    const mv = await prisma.stockMovement.findFirstOrThrow({ where: { sourceId: adj.body.id } });
    expect(jakartaDateOf(mv.occurredAt)).toBe(SIM_DAY);
    await app.get(OutboxService).processBatch();
    const je = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: adj.body.id } });
    expect(je.entryDate.toISOString().slice(0, 10)).toBe(SIM_DAY);
  });

  it('tanpa header atau dengan header rusak: tanggal hari ini', async () => {
    expect((await pr(sim1, '1')).body.docNo).toContain(`/${thisMonth()}/`);
    expect((await pr(sim1, '1', 'kemarin')).body.docNo).toContain(`/${thisMonth()}/`);
  });
});
