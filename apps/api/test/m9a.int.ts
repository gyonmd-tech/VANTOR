/** M9a (ADR-034): the live office feed — signed in, permitted, filtered to the viewer's branches. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { uuidv7 } from '@vantor/domain-kit';
import { ADMIN_PASSWORD, VIEWER, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
let base = '';
let cookie = '';
const RUN = `O${Date.now().toString(36).toUpperCase().slice(-5)}`;
const ids = { mine: '', other: '' };

/** Insert an outbox row as already processed (no handler runs, so no other test sees a pending event). */
async function outbox(type: string, branchId: string | null, docNo: string, summary: Record<string, string | number>) {
  const id = uuidv7();
  const at = new Date();
  await prisma.outboxEvent.create({
    data: {
      id,
      companyId: seeded.companyId,
      type,
      aggregateType: 'Test',
      aggregateId: uuidv7(),
      status: 'PROCESSED',
      occurredAt: at,
      processedAt: at,
      payload: { id, type, occurredAt: at.toISOString(), companyId: seeded.companyId, branchId, actor: { userId: null, roles: [] }, aggregate: { type: 'Test', id, documentNo: docNo }, summary, correlationId: id, payload: { customerName: 'Rahasia' } },
    },
  });
  return id;
}

/** Open the stream and collect its text until `until` matches or `ms` passes. */
async function read(headers: Record<string, string>, until: (text: string) => boolean, ms = 6000): Promise<{ status: number; text: string }> {
  const ac = new AbortController();
  const res = await fetch(`${base}/api/v1/events/stream`, { headers: { cookie, ...headers }, signal: ac.signal });
  if (res.status !== 200 || !res.body) {
    ac.abort();
    return { status: res.status, text: '' };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = '';
  const stop = Date.now() + ms;
  try {
    while (Date.now() < stop && !until(text)) {
      const chunk = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), stop - Date.now()))]);
      if (!chunk || chunk.done) break;
      text += dec.decode(chunk.value);
    }
  } finally {
    ac.abort();
  }
  return { status: 200, text };
}

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  const admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const mk = async (code: string) => (await admin.agent.post('/api/v1/branches').set('x-csrf-token', admin.csrf).send({ code, name: `Cabang ${code}`, kind: 'WAREHOUSE' }).expect(201)).body.id as string;
  ids.mine = await mk(`OM${RUN}`);
  ids.other = await mk(`OX${RUN}`);
  // The admin may see the first branch only.
  await prisma.userBranchAccess.deleteMany({ where: { userId: seeded.adminId, branchId: ids.other } });
  await prisma.userBranchAccess.createMany({ data: [{ userId: seeded.adminId, branchId: ids.mine }], skipDuplicates: true });
  const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: ADMIN_PASSWORD }) });
  cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}, 60_000);

afterAll(async () => {
  // These rows are not real documents: other suites replay the outbox into journals.
  await prisma?.outboxEvent.deleteMany({ where: { aggregateType: 'Test' } });
  await app?.close();
});

describe('aliran event Live /events/stream', () => {
  it('wajib masuk dan wajib izin Kantor 3D', async () => {
    expect((await fetch(`${base}/api/v1/events/stream`)).status).toBe(401);
    const v = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(VIEWER) });
    const vc = v.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    expect((await fetch(`${base}/api/v1/events/stream`, { headers: { cookie: vc } })).status).toBe(403);
  });

  it('mengirim event cabang yang boleh dilihat saja, tanpa data pribadi', async () => {
    const pending = read({}, (t) => t.includes(`GR-${RUN}-A`));
    await new Promise((r) => setTimeout(r, 1500)); // the hub starts polling with the first viewer
    await outbox('purchasing.GoodsReceived', ids.other, `GR-${RUN}-X`, { value: '100.00', lines: 1 });
    await outbox('core.ProductCreated', ids.mine, `PRD-${RUN}`, {});
    await outbox('purchasing.GoodsReceived', ids.mine, `GR-${RUN}-A`, { value: '1250000.00', lines: 4 });
    const { status, text } = await pending;
    expect(status).toBe(200);
    expect(text).toContain(': tersambung');
    expect(text).toContain(`"docNo":"GR-${RUN}-A"`);
    expect(text).toContain('"kind":"GR_POSTED"');
    expect(text).toContain(`"branchCode":"OM${RUN}"`);
    expect(text).not.toContain(`GR-${RUN}-X`); // a branch the viewer may not access
    expect(text).not.toContain(`PRD-${RUN}`); // not an office event
    expect(text).not.toContain('Rahasia');
  }, 20_000);

  it('sambung ulang dengan Last-Event-ID mengirim yang terlewat', async () => {
    const before = await outbox('distribution.TripDeparted', ids.mine, `TRP-${RUN}-1`, { stops: 5 });
    await outbox('distribution.TripDeparted', ids.mine, `TRP-${RUN}-2`, { stops: 6 });
    const { text } = await read({ 'last-event-id': before }, (t) => t.includes(`TRP-${RUN}-2`), 4000);
    expect(text).toContain(`TRP-${RUN}-2`);
    expect(text).not.toContain(`TRP-${RUN}-1"`);
  }, 15_000);
});
