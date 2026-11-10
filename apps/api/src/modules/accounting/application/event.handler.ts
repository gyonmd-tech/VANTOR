import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import type { DomainEvent, OutboxHandler } from '../../../platform/outbox/domain-event.js';
import { EventPoster, POSTED_EVENT_TYPES } from './event-poster.js';

/** New stock & purchasing events → journals (ADR-017). A failure leaves the event to retry / FAILED. */
@Injectable()
export class AccountingEventHandler implements OutboxHandler, OnModuleInit {
  readonly handles = [...POSTED_EVENT_TYPES];

  constructor(
    private readonly outbox: OutboxService,
    private readonly poster: EventPoster,
  ) {}

  onModuleInit(): void {
    this.outbox.register(this);
  }

  async handle(event: DomainEvent, tx: Tx): Promise<void> {
    await this.poster.post(tx, event);
  }
}
