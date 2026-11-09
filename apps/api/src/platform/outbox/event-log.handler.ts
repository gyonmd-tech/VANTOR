import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { DomainEvent, OutboxHandler } from './domain-event.js';
import { OutboxService } from './outbox.service.js';

/**
 * Proof-of-pattern consumer for M0: logs every event. Real consumers (Accounting journals in M4,
 * SSE stream for the 3D Office in M9) register the same way.
 */
@Injectable()
export class EventLogHandler implements OutboxHandler, OnModuleInit {
  readonly handles = '*' as const;
  private readonly logger = new Logger('DomainEvent');

  constructor(private readonly outbox: OutboxService) {}

  onModuleInit(): void {
    this.outbox.register(this);
  }

  async handle(event: DomainEvent): Promise<void> {
    this.logger.log(
      { type: event.type, aggregate: event.aggregate, correlationId: event.correlationId },
      `event ${event.type}`,
    );
  }
}
