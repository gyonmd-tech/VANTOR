import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import type { DomainEvent, OutboxHandler } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { ApprovalEvents, type ApprovalEventPayload } from '../../core/approvals/public/events.js';
import { OrdersService } from './orders.service.js';
import { ReturnsService } from './returns.service.js';
import { InvoicesService } from './invoices.service.js';

/** Approval outcomes for PO / PRT / PI (ADR-014 pattern, ADR-016 §6). Idempotent per document status. */
@Injectable()
export class PurchasingApprovalHandler implements OutboxHandler, OnModuleInit {
  readonly handles = [ApprovalEvents.Approved, ApprovalEvents.Rejected];

  constructor(
    private readonly outbox: OutboxService,
    private readonly orders: OrdersService,
    private readonly returns: ReturnsService,
    private readonly invoices: InvoicesService,
  ) {}

  onModuleInit(): void {
    this.outbox.register(this);
  }

  async handle(event: DomainEvent, tx: Tx): Promise<void> {
    const p = event.payload as ApprovalEventPayload;
    if (!['PO', 'PRT', 'PI'].includes(p.docType)) return;
    const approved = event.type === ApprovalEvents.Approved;
    const actor: Actor = {
      userId: p.decidedBy ?? event.actor.userId ?? '',
      companyId: event.companyId,
      username: 'system',
      fullName: 'Sistem (approval)',
      roles: event.actor.roles,
      roleIds: [],
      permissions: new Set(),
      branchIds: [],
      sessionId: '',
      requestId: event.correlationId,
      ip: null,
    };
    if (p.docType === 'PO') await this.orders.decided(tx, actor, p.docId, approved);
    else if (p.docType === 'PRT') await (approved ? this.returns.post(tx, actor, p.docId) : this.returns.reject(tx, actor, p.docId));
    else await this.invoices.decided(tx, actor, p.docId, approved);
  }
}
