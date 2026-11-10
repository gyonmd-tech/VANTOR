import { Injectable, Logger } from '@nestjs/common';
import type { ReplayResultDto } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { DomainEvent } from '../../../platform/outbox/domain-event.js';
import { EventPoster, POSTED_EVENT_TYPES } from './event-poster.js';

const BATCH = 200;

/**
 * Q1 B / ADR-017 §1: build the ledger from every stored event, in the order they happened, through
 * the same posting code as live events. Safe to run again: posted events are skipped.
 */
@Injectable()
export class ReplayService {
  private readonly logger = new Logger('AccountingReplay');

  constructor(
    private readonly prisma: PrismaService,
    private readonly poster: EventPoster,
  ) {}

  async replay(companyId: string): Promise<ReplayResultDto> {
    const result: ReplayResultDto = { events: 0, posted: 0, skipped: 0, failed: [] };
    let after: { at: Date; id: string } | null = null;
    for (;;) {
      const rows: { id: string; occurred_at: Date; payload: DomainEvent }[] = after
        ? await this.prisma.$queryRaw`
            SELECT id, occurred_at, payload FROM core.outbox_events
            WHERE company_id = ${companyId}::uuid AND status = 'PROCESSED' AND type = ANY(${POSTED_EVENT_TYPES}::text[])
              AND (occurred_at, id) > (${after.at}, ${after.id}::uuid)
            ORDER BY occurred_at, id LIMIT ${BATCH}`
        : await this.prisma.$queryRaw`
            SELECT id, occurred_at, payload FROM core.outbox_events
            WHERE company_id = ${companyId}::uuid AND status = 'PROCESSED' AND type = ANY(${POSTED_EVENT_TYPES}::text[])
            ORDER BY occurred_at, id LIMIT ${BATCH}`;
      if (rows.length === 0) break;
      for (const row of rows) {
        result.events++;
        try {
          const posted = await this.prisma.tx((tx) => this.poster.post(tx, row.payload), { timeoutMs: 60_000 });
          if (posted) result.posted++;
          else result.skipped++;
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          this.logger.warn({ eventId: row.id, error }, 'Replay: event not posted');
          result.failed.push({ eventId: row.id, type: row.payload.type, error: error.slice(0, 300) });
        }
      }
      const last = rows[rows.length - 1]!;
      after = { at: last.occurred_at, id: last.id };
    }
    return result;
  }
}
