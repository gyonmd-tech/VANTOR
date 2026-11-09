import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../../generated/prisma/client.js';
import { AppConfig } from '../../config.js';

/** Transaction-scoped client handed to repositories and facades (one DB transaction per use case). */
export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: AppConfig) {
    // Schemas are explicit in every model (@@schema), so the `?schema=` hint is not needed by pg.
    const connectionString = config.databaseUrl.replace(/\?.*$/, '');
    super({ adapter: new PrismaPg({ connectionString }) });
  }

  /**
   * Run `fn` inside a single DB transaction (step 2 of the use case pattern, docs/foundation/07 §4).
   * Default timeout 5 s keeps user-facing writes short; bulk jobs (Data Hub) pass a longer one.
   */
  tx<T>(fn: (tx: Tx) => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<T> {
    return this.$transaction(fn, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: opts.timeoutMs ?? 5_000,
      maxWait: 10_000,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
