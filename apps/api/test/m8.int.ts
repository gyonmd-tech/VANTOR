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

describe('usulan min/max dari forecast (ADR-031, spec D8, DP-R04)', () => {
  let bot: Agent;
  let ops: Agent;
  const send = (minQ: string, maxQ: string, run = 'run-1') =>
    post(bot, '/api/v1/inventory/reorder-proposals', { runId: run, proposals: [{ productId: ids.prod, warehouseId: ids.wh, proposedMin: minQ, proposedMax: maxQ, dailyForecast: '4.5', leadTimeDays: 5, abc: 'A', xyz: 'Y', reason: 'Permintaan naik' }] });

  beforeAll(async () => {
    const role = await prisma.role.create({ data: { id: uuidv7(), code: `FC_${RUN}`, name: 'Forecast uji' } });
    await prisma.rolePermission.createMany({ data: ['inventory.reorder.propose', 'inventory.stock.view'].map((permissionKey) => ({ roleId: role.id, permissionKey })) });
    await post(admin, '/api/v1/users', { username: `fc.${RUN.toLowerCase()}`, fullName: 'Forecast', password: PW, roleIds: [role.id], branchIds: [ids.branch] }).expect(201);
    await post(admin, '/api/v1/users', { username: `opsfc.${RUN.toLowerCase()}`, fullName: 'Ops', password: PW, roleIds: [seeded.roleIds.OPS_MANAGER!], branchIds: [ids.branch] }).expect(201);
    bot = await loginAs(app, `fc.${RUN.toLowerCase()}`, PW);
    ops = await loginAs(app, `opsfc.${RUN.toLowerCase()}`, PW);
  });

  it('hanya akun forecast yang boleh mengirim; usulan baru menggantikan yang tertunda', async () => {
    await send('10', '30').then((r) => expect(r.status).toBe(201));
    await post(ops, '/api/v1/inventory/reorder-proposals', { runId: 'x', proposals: [] }).expect(403); // permission first
    const again = await send('12', '36', 'run-2').expect(201);
    expect(again.body).toMatchObject({ created: 1, superseded: 1 });
    const list = await ops.agent.get('/api/v1/inventory/reorder-proposals').query({ warehouseId: ids.wh }).expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ proposedMin: '12', proposedMax: '36', currentMin: null, status: 'PENDING' });
    await send('40', '20').expect(422); // max < min
  });

  it('disetujui → min/max aktif berubah (audit); ditolak & kedaluwarsa tidak mengubah apa pun', async () => {
    const [p] = (await ops.agent.get('/api/v1/inventory/reorder-proposals').query({ warehouseId: ids.wh }).expect(200)).body.data;
    // Only the approver permission decides.
    await post(bot, '/api/v1/inventory/reorder-proposals/decide', { ids: [p.id], decision: 'APPROVE' }).expect(403);
    const d = await post(ops, '/api/v1/inventory/reorder-proposals/decide', { ids: [p.id], decision: 'APPROVE' }).expect(200);
    expect(d.body).toMatchObject({ approved: 1, skipped: 0 });
    const rule = await prisma.reorderRule.findUniqueOrThrow({ where: { productId_warehouseId: { productId: ids.prod, warehouseId: ids.wh } } });
    expect([rule.minQty.toString(), rule.maxQty.toString()]).toEqual(['12', '36']);
    expect(await prisma.auditLog.count({ where: { entity: 'inventory.reorder_rule', entityId: rule.id } })).toBeGreaterThan(0);
    // Deciding twice does nothing.
    expect((await post(ops, '/api/v1/inventory/reorder-proposals/decide', { ids: [p.id], decision: 'REJECT' }).expect(200)).body).toMatchObject({ rejected: 0, skipped: 1 });

    const r2 = (await send('20', '50', 'run-3').expect(201)) && (await ops.agent.get('/api/v1/inventory/reorder-proposals').query({ warehouseId: ids.wh }).expect(200)).body.data[0];
    expect(r2.currentMin).toBe('12');
    await post(ops, '/api/v1/inventory/reorder-proposals/decide', { ids: [r2.id], decision: 'REJECT' }).expect(200);
    const r3 = (await send('25', '60', 'run-4').expect(201)) && (await ops.agent.get('/api/v1/inventory/reorder-proposals').query({ warehouseId: ids.wh }).expect(200)).body.data[0];
    await prisma.reorderProposal.update({ where: { id: r3.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await post(ops, '/api/v1/inventory/reorder-proposals/decide', { ids: [r3.id], decision: 'APPROVE' }).expect(200)).body).toMatchObject({ approved: 0, skipped: 1 });
    expect((await prisma.reorderProposal.findUniqueOrThrow({ where: { id: r3.id } })).status).toBe('EXPIRED');
    const after = await prisma.reorderRule.findUniqueOrThrow({ where: { productId_warehouseId: { productId: ids.prod, warehouseId: ids.wh } } });
    expect(after.minQty.toString()).toBe('12');
  });
});

describe('zona waktu koneksi database (PG_UTC)', () => {
  it('waktu yang dikirim aplikasi tersimpan sebagai instan yang sama, apa pun zona default server', async () => {
    const d = new Date('2026-01-01T01:00:00.000Z'); // 08:00 WIB
    const [r] = await prisma.$queryRaw<{ tz: string; wib: string; back: Date }[]>`
      SELECT current_setting('TimeZone') AS tz, (${d}::timestamptz AT TIME ZONE 'Asia/Jakarta')::text AS wib, ${d}::timestamptz AS back`;
    expect(r!.tz).toBe('UTC');
    expect(r!.wib).toBe('2026-01-01 08:00:00');
    expect(r!.back.toISOString()).toBe(d.toISOString());
  });
});
