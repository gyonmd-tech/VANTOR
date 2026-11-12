import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import type { DomainEvent, OutboxHandler } from '../../../platform/outbox/domain-event.js';
import { ApprovalEvents, type ApprovalEventPayload } from '../../core/approvals/public/events.js';
import { TripsService } from './trips.service.js';

/** Approval outcome of a trip expense at/above the limit (DST-R10, ADR-014 pattern). Idempotent. */
@Injectable()
export class DistributionApprovalHandler implements OutboxHandler, OnModuleInit {
  readonly handles = [ApprovalEvents.Approved, ApprovalEvents.Rejected];

  constructor(
    private readonly outbox: OutboxService,
    private readonly trips: TripsService,
  ) {}

  onModuleInit(): void {
    this.outbox.register(this);
  }

  async handle(event: DomainEvent, tx: Tx): Promise<void> {
    const p = event.payload as ApprovalEventPayload;
    if (p.docType !== 'TRIP_EXPENSE') return;
    await this.trips.expenseDecided(tx, p.docId, event.type === ApprovalEvents.Approved);
  }
}
