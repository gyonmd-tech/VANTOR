/**
 * Build the general ledger from every stored event (spec m4 C4, ADR-017). Idempotent.
 *   pnpm --filter @vantor/api accounting:replay
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';

process.env.OUTBOX_WORKER = 'off'; // the running API keeps processing new events
process.env.VITEST = process.env.VITEST ?? 'cli'; // do not start the HTTP server from main.ts

const { AppModule } = await import('../app.module.js');
const { ReplayService } = await import('../modules/accounting/application/replay.service.js');
const { PrismaService } = await import('../platform/prisma/prisma.service.js');

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['warn', 'error'] });
try {
  const prisma = app.get(PrismaService);
  const companies = await prisma.company.findMany({ select: { id: true, code: true } });
  for (const c of companies) {
    const r = await app.get(ReplayService).replay(c.id);
    console.log(`${c.code}: ${r.events} event · ${r.posted} jurnal baru · ${r.skipped} dilewati · ${r.failed.length} gagal`);
    for (const f of r.failed.slice(0, 20)) console.log(`  ✗ ${f.type} ${f.eventId}: ${f.error}`);
    if (r.failed.length) process.exitCode = 1;
  }
} finally {
  await app.close();
}
