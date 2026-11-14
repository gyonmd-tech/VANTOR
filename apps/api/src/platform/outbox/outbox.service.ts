import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AppConfig } from '../../config.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { DomainEvent, OutboxHandler } from './domain-event.js';
import { runAtBusinessTime } from '../clock/sim-clock.js';

export const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 50;
const POLL_MS = 1000;

type Row = { id: string; payload: DomainEvent; attempts: number };

/**
 * Transactional outbox (ADR-005).
 * - `add()` is called inside the business transaction, so the event commits atomically with the change.
 * - The worker polls with FOR UPDATE SKIP LOCKED (safe with several API instances), dispatches to
 *   handlers, and retries with exponential backoff; after MAX_ATTEMPTS the event becomes FAILED.
 */
@Injectable()
export class OutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Outbox');
  private readonly handlers: OutboxHandler[] = [];
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  register(handler: OutboxHandler): void {
    this.handlers.push(handler);
  }

  async add(tx: Tx, event: DomainEvent): Promise<void> {
    await tx.outboxEvent.create({
      data: {
        id: event.id,
        companyId: event.companyId,
        type: event.type,
        aggregateType: event.aggregate.type,
        aggregateId: event.aggregate.id,
        payload: event as unknown as Prisma.InputJsonValue,
        occurredAt: new Date(event.occurredAt),
      },
    });
  }

  onModuleInit(): void {
    if (!this.config.outboxWorker) return;
    this.timer = setInterval(() => void this.tick(), POLL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while ((await this.processBatch()) === BATCH_SIZE) {
        /* drain backlog */
      }
    } catch (err) {
      this.logger.error({ err }, 'Outbox tick failed');
    } finally {
      this.running = false;
    }
  }

  /** Process one batch. Returns how many events were picked. Public for tests and admin "retry now". */
  async processBatch(): Promise<number> {
    return this.prisma.tx(async (tx) => {
      const rows = await tx.$queryRaw<Row[]>`
        SELECT id, payload, attempts FROM core.outbox_events
        WHERE status = 'PENDING' AND next_attempt_at <= now()
        ORDER BY occurred_at, id
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED`;

      for (const row of rows) {
        try {
          // Each event gets a savepoint so one failing handler does not roll back the whole batch.
          await tx.$executeRawUnsafe('SAVEPOINT outbox_evt');
          const at = new Date(row.payload.occurredAt);
          await runAtBusinessTime(Number.isNaN(at.getTime()) ? null : at, async () => {
            for (const h of this.handlersFor(row.payload.type)) await h.handle(row.payload, tx);
          });
          await tx.$executeRawUnsafe('RELEASE SAVEPOINT outbox_evt');
          await tx.outboxEvent.update({
            where: { id: row.id },
            data: { status: 'PROCESSED', processedAt: new Date(), attempts: row.attempts + 1 },
          });
        } catch (err) {
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT outbox_evt');
          const attempts = row.attempts + 1;
          const failed = attempts >= MAX_ATTEMPTS;
          this.logger.warn({ err, eventId: row.id, attempts }, 'Outbox handler failed');
          await tx.outboxEvent.update({
            where: { id: row.id },
            data: {
              attempts,
              status: failed ? 'FAILED' : 'PENDING',
              lastError: err instanceof Error ? err.message.slice(0, 2000) : String(err),
              nextAttemptAt: new Date(Date.now() + 2 ** attempts * 1000),
            },
          });
        }
      }
      return rows.length;
    });
  }

  private handlersFor(type: string): OutboxHandler[] {
    return this.handlers.filter((h) => h.handles === '*' || h.handles.includes(type));
  }
}
