import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { NumberingFacade } from '../src/modules/core/numbering/public/numbering.facade.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>>;
let admin: Agent;

// Unique per run: the test DB is never wiped.
const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const PW = 'Rahasia-Uji-12345';

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
});
afterAll(async () => {
  await app?.close();
});

const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const patch = (a: Agent, url: string, body: object) => a.agent.patch(url).set('x-csrf-token', a.csrf).send(body);
const put = (a: Agent, url: string, body: object) => a.agent.put(url).set('x-csrf-token', a.csrf).send(body);
const del = (a: Agent, url: string) => a.agent.delete(url).set('x-csrf-token', a.csrf);

async function createUser(username: string, roleCodes: string[], branchCodes: string[]) {
  const res = await post(admin, '/api/v1/users', {
    username,
    fullName: `Uji ${username}`,
    password: PW,
    roleIds: roleCodes.map((c) => seeded.roleIds[c]!),
    branchIds: branchCodes.map((c) => seeded.branchByCode[c]!),
  }).expect(201);
  return res.body as { id: string };
}

describe('organisasi (A2)', () => {
  it('membuat cabang, gudang, lokasi dan menolak kode ganda', async () => {
    const branch = await post(admin, '/api/v1/branches', { code: `T-${RUN}`, name: 'Toko Uji', kind: 'STORE' }).expect(201);
    await post(admin, '/api/v1/branches', { code: `T-${RUN}`, name: 'Ganda', kind: 'STORE' }).expect(409);
    const wh = await post(admin, '/api/v1/warehouses', { branchId: branch.body.id, code: `W-${RUN}`, name: 'Gudang Uji' }).expect(201);
    await post(admin, `/api/v1/warehouses/${wh.body.id}/locations`, { code: 'a-01', name: 'Rak A', type: 'STORAGE' }).expect(201);
    await post(admin, `/api/v1/warehouses/${wh.body.id}/locations`, { code: 'A-01', name: 'Ganda', type: 'STORAGE' }).expect(409);
    const list = await admin.agent.get('/api/v1/branches').expect(200);
    const b = (list.body as { code: string; warehouses: { locationCount: number }[] }[]).find((x) => x.code === `T-${RUN}`)!;
    expect(b.warehouses[0]!.locationCount).toBe(1);
  });
});

describe('pengguna & peran (A3/A4/A5)', () => {
  it('menolak menonaktifkan diri sendiri (CORE-R09)', async () => {
    const res = await patch(admin, `/api/v1/users/${seeded.adminId}`, { isActive: false }).expect(403);
    expect(res.body.code).toBe('CORE_USER_SELF_DEACTIVATE_FORBIDDEN');
  });

  it('menonaktifkan user mencabut sesinya (CORE-R10)', async () => {
    const u = await createUser(`kasir${RUN.toLowerCase()}`, ['CASHIER'], ['TK-BKS']);
    const kasir = await loginAs(app, `kasir${RUN.toLowerCase()}`, PW);
    await kasir.agent.get('/api/v1/auth/me').expect(200);
    await patch(admin, `/api/v1/users/${u.id}`, { isActive: false }).expect(200);
    await kasir.agent.get('/api/v1/auth/me').expect(401);
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({ username: `kasir${RUN.toLowerCase()}`, password: PW }).expect(422);
  });

  it('peran ADMIN tidak bisa diubah; izin tak dikenal ditolak; peran terpakai tidak bisa dihapus', async () => {
    await patch(admin, `/api/v1/roles/${seeded.roleIds.ADMIN}`, { name: 'Admin Baru' }).expect(422);
    await post(admin, '/api/v1/roles', { code: `R_${RUN}`, name: 'Uji', permissions: ['core.zzz.view'] }).expect(422);
    const role = await post(admin, '/api/v1/roles', { code: `R_${RUN}`, name: 'Peran Uji', permissions: ['core.product.view'] }).expect(201);
    await createUser(`pemakai${RUN.toLowerCase()}`, [`R_${RUN}`].map(() => 'CASHIER'), []);
    const cashierDel = await del(admin, `/api/v1/roles/${seeded.roleIds.CASHIER}`).expect(409);
    expect(cashierDel.body.code).toBe('CORE_ROLE_IN_USE_CONFLICT');
    await del(admin, `/api/v1/roles/${role.body.id}`).expect(204);
  });

  it('ganti password sendiri: password lama salah ditolak, sesi lain dicabut', async () => {
    const name = `ganti${RUN.toLowerCase()}`;
    await createUser(name, ['CASHIER'], []);
    const s1 = await loginAs(app, name, PW);
    const s2 = await loginAs(app, name, PW);
    await post(s1, '/api/v1/auth/change-password', { currentPassword: 'salah', newPassword: 'Baru-Sekali-999', confirmPassword: 'Baru-Sekali-999' }).expect(422);
    const ok = await post(s1, '/api/v1/auth/change-password', { currentPassword: PW, newPassword: 'Baru-Sekali-999', confirmPassword: 'Baru-Sekali-999' }).expect(200);
    expect(ok.body.revokedSessions).toBe(1);
    await s1.agent.get('/api/v1/auth/me').expect(200);
    await s2.agent.get('/api/v1/auth/me').expect(401);
  });
});

describe('pengaturan (A6)', () => {
  it('memberi default, menyimpan dengan versi, menolak nilai tidak valid & versi basi', async () => {
    const cur = await admin.agent.get('/api/v1/settings/tax').expect(200);
    expect(cur.body.value.vatRate).toBeDefined();
    const saved = await put(admin, '/api/v1/settings/tax', { value: { ...cur.body.value, vatRate: '12' }, version: cur.body.version }).expect(200);
    expect(saved.body).toMatchObject({ value: { vatRate: '12' }, version: cur.body.version + 1 });
    await put(admin, '/api/v1/settings/tax', { value: cur.body.value, version: cur.body.version }).expect(409);
    await put(admin, '/api/v1/settings/tax', { value: { vatRate: 'sebelas' }, version: saved.body.version }).expect(422);
    await admin.agent.get('/api/v1/settings/tidak-ada').expect(400);
    await put(admin, '/api/v1/settings/tax', { value: { ...cur.body.value, vatRate: '11' }, version: saved.body.version }).expect(200);
  });
});

describe('penomoran (A7, CORE-R12)', () => {
  it('paralel menghasilkan nomor berurutan berbeda; rollback tidak membuat celah', async () => {
    const numbering = app.get(NumberingFacade);
    const input = { companyId: seeded.companyId, docType: 'PO', branchId: seeded.branchByCode['DC-CKR']!, date: new Date() };
    const seqOf = (no: string) => Number(no.split('/').pop());

    const [a, b] = await Promise.all([prisma.tx((tx) => numbering.next(tx, input)), prisma.tx((tx) => numbering.next(tx, input))]);
    expect(a).toMatch(/^PO\/DC-CKR\/\d{4}\/\d{2}\/\d{5}$/);
    expect(Math.abs(seqOf(a) - seqOf(b))).toBe(1);

    let rolledBack = '';
    await prisma
      .tx(async (tx) => {
        rolledBack = await numbering.next(tx, input);
        throw new Error('batal');
      })
      .catch(() => undefined);
    const after = await prisma.tx((tx) => numbering.next(tx, input));
    expect(after).toBe(rolledBack);
  });

  it('format bisa diubah dengan validasi token', async () => {
    await put(admin, '/api/v1/document-formats/TEST', { name: 'Uji', pattern: 'UJI-{SEQ:9}', resetPeriod: 'YEARLY' }).expect(400);
    await put(admin, '/api/v1/document-formats/TEST', { name: 'Uji Aturan Approval', pattern: 'UJI/{BRANCH}/{YYYY}/{SEQ:4}', resetPeriod: 'YEARLY' }).expect(200);
    const list = await admin.agent.get('/api/v1/document-formats').expect(200);
    expect((list.body as { docType: string; preview: string }[]).find((f) => f.docType === 'TEST')!.preview).toMatch(/^UJI\/[A-Z0-9-]+\/\d{4}\/\d{4}$/);
  });
});

describe('approval (A8/A9)', () => {
  it('PO ≥ 50 jt butuh 2 level; pengaju tidak boleh menyetujui; event terbit setelah final', async () => {
    const ops = `ops${RUN.toLowerCase()}`;
    const dir = `dir${RUN.toLowerCase()}`;
    await createUser(ops, ['OPS_MANAGER'], ['DC-CKR']);
    await createUser(dir, ['DIRECTOR'], ['DC-CKR']);
    const opsA = await loginAs(app, ops, PW);
    const dirA = await loginAs(app, dir, PW);

    const sub = await post(admin, '/api/v1/approval-rules/test', {
      amount: '60000000',
      branchId: seeded.branchByCode['DC-CKR'],
      description: `Uji PO besar ${RUN}`,
    }).expect(201);
    expect(sub.body).toMatchObject({ status: 'PENDING', levels: 2 });
    const id = sub.body.requestId as string;

    // Director cannot decide level 1; ops can, and sees it in "mine".
    const dirFirst = await post(dirA, `/api/v1/approvals/${id}/decide`, { decision: 'APPROVE' }).expect(403);
    expect(dirFirst.body.code).toBe('CORE_APPROVAL_DECIDE_FORBIDDEN');
    const mine = await opsA.agent.get('/api/v1/approvals').query({ box: 'mine' }).expect(200);
    expect((mine.body.data as { id: string; canDecide: boolean }[]).find((r) => r.id === id)?.canDecide).toBe(true);
    const count = await opsA.agent.get('/api/v1/approvals/count').expect(200);
    expect(count.body.pending).toBeGreaterThanOrEqual(1);

    const l1 = await post(opsA, `/api/v1/approvals/${id}/decide`, { decision: 'APPROVE', note: 'OK level 1' }).expect(200);
    expect(l1.body).toMatchObject({ status: 'PENDING', currentLevel: 2 });
    const l2 = await post(dirA, `/api/v1/approvals/${id}/decide`, { decision: 'APPROVE' }).expect(200);
    expect(l2.body.status).toBe('APPROVED');
    expect(l2.body.steps.map((s: { status: string }) => s.status)).toEqual(['APPROVED', 'APPROVED']);

    const events = await prisma.outboxEvent.findMany({ where: { aggregateId: id }, orderBy: { occurredAt: 'asc' } });
    expect(events.map((e) => e.type)).toEqual(['core.ApprovalRequested', 'core.ApprovalApproved']);
  });

  it('PO kecil 1 level; tolak menutup permintaan; pengaju (admin) tidak bisa memutuskan', async () => {
    const sub = await post(admin, '/api/v1/approval-rules/test', { amount: '1000000', branchId: null, description: `Uji kecil ${RUN}` }).expect(201);
    expect(sub.body.levels).toBe(1);
    const own = await post(admin, `/api/v1/approvals/${sub.body.requestId}/decide`, { decision: 'APPROVE' }).expect(403);
    expect(own.body.detail).toMatch(/Pengaju/);

    const ops = `opsb${RUN.toLowerCase()}`;
    await createUser(ops, ['OPS_MANAGER'], []);
    const opsA = await loginAs(app, ops, PW);
    const rej = await post(opsA, `/api/v1/approvals/${sub.body.requestId}/decide`, { decision: 'REJECT', note: 'Tidak perlu' }).expect(200);
    expect(rej.body.status).toBe('REJECTED');
  });

  it('cabang tanpa akses tidak muncul di kotak masuk dan tidak bisa diputuskan (CORE-R14)', async () => {
    const ops = `opsc${RUN.toLowerCase()}`;
    await createUser(ops, ['OPS_MANAGER'], ['TK-TMB']);
    const opsA = await loginAs(app, ops, PW);
    const sub = await post(admin, '/api/v1/approval-rules/test', { amount: '5', branchId: seeded.branchByCode['DC-CKR'], description: `Uji cabang ${RUN}` }).expect(201);
    const mine = await opsA.agent.get('/api/v1/approvals').query({ box: 'mine' }).expect(200);
    expect((mine.body.data as { id: string }[]).some((r) => r.id === sub.body.requestId)).toBe(false);
    await post(opsA, `/api/v1/approvals/${sub.body.requestId}/decide`, { decision: 'APPROVE' }).expect(403);
  });
});

describe('analitik sistem (A10)', () => {
  it('ringkasan, event gagal bisa diulang, audit bisa difilter, sesi bisa dicabut', async () => {
    const ov = await admin.agent.get('/api/v1/system/overview').expect(200);
    expect(ov.body.logins7d).toHaveLength(7);
    expect(ov.body.database.sizeBytes).toBeGreaterThan(0);

    const ev = await prisma.outboxEvent.findFirstOrThrow({ where: { companyId: seeded.companyId }, orderBy: { occurredAt: 'desc' } });
    await prisma.outboxEvent.update({ where: { id: ev.id }, data: { status: 'FAILED', attempts: 5, lastError: 'uji' } });
    const failed = await admin.agent.get('/api/v1/system/events').query({ status: 'FAILED' }).expect(200);
    expect((failed.body.data as { id: string }[]).some((e) => e.id === ev.id)).toBe(true);
    await post(admin, `/api/v1/system/events/${ev.id}/retry`).expect(204);
    await post(admin, `/api/v1/system/events/${ev.id}/retry`).expect(409);
    await app.get(OutboxService).processBatch();
    expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe('PROCESSED');

    const audit = await admin.agent.get('/api/v1/audit-logs').query({ action: 'RETRY_EVENT', entityId: ev.id }).expect(200);
    expect(audit.body.meta.total).toBe(1);

    const name = `sesi${RUN.toLowerCase()}`;
    await createUser(name, ['CASHIER'], []);
    const victim = await loginAs(app, name, PW);
    const sessions = await admin.agent.get('/api/v1/system/sessions').expect(200);
    const s = (sessions.body as { id: string; user: { username: string }; isCurrent: boolean }[]).find((x) => x.user.username === name)!;
    await del(admin, `/api/v1/system/sessions/${s.id}`).expect(204);
    await victim.agent.get('/api/v1/auth/me').expect(401);
  });

  it('kasir tidak bisa membuka area admin (403)', async () => {
    const name = `kasirx${RUN.toLowerCase()}`;
    await createUser(name, ['CASHIER'], []);
    const kasir = await loginAs(app, name, PW);
    for (const url of ['/api/v1/system/overview', '/api/v1/users', '/api/v1/settings', '/api/v1/approval-rules', '/api/v1/audit-logs']) {
      await kasir.agent.get(url).expect(403);
    }
  });
});
