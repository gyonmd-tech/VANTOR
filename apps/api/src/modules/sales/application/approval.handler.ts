import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import type { DomainEvent, OutboxHandler } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { ApprovalEvents, type ApprovalEventPayload } from '../../core/approvals/public/events.js';
import { OrdersService } from './orders.service.js';
import { SalesReturnsService } from './returns.service.js';

/** Approval outcomes for SO / SRT (ADR-014 pattern). Idempotent per document status. */
@Injectable()
export class SalesApprovalHandler implements OutboxHandler, OnModuleInit {
  readonly handles = [ApprovalEvents.Approved, ApprovalEvents.Rejected];

  constructor(
    private readonly outbox: OutboxService,
    private readonly orders: OrdersService,
    private readonly returns: SalesReturnsService,
  ) {}

  onModuleInit(): void {
    this.outbox.register(this);
  }

  async handle(event: DomainEvent, tx: Tx): Promise<void> {
    const p = event.payload as ApprovalEventPayload;
    if (p.docType !== 'SO' && p.docType !== 'SRT') return;
    const ok = event.type === ApprovalEvents.Approved;
    // The order's own creator acts for the stock reservation; roles keep the salesman scope off.
    const actor: Actor = { userId: p.decidedBy ?? event.actor.userId ?? '', companyId: event.companyId, username: 'system', fullName: 'Sistem (approval)', roles: ['SALES_MANAGER'], roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: event.correlationId, ip: null };
    if (p.docType === 'SO') await this.orders.decided(tx, actor, p.docId, ok);
    else await this.returns.decided(tx, actor, p.docId, ok);
  }
}
