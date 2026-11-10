import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import type { DomainEvent, OutboxHandler } from '../../../platform/outbox/domain-event.js';
import { ApprovalEvents, type ApprovalEventPayload } from '../../core/approvals/public/events.js';
import { PaymentsService } from './payments.service.js';
import { CashService } from './cash.service.js';
import { JournalsService } from './journals.service.js';
import { systemActor } from './support.js';

/** Approval outcomes for PAY / CB / JV (ADR-014 pattern). Idempotent per document status. */
@Injectable()
export class AccountingApprovalHandler implements OutboxHandler, OnModuleInit {
  readonly handles = [ApprovalEvents.Approved, ApprovalEvents.Rejected];

  constructor(
    private readonly outbox: OutboxService,
    private readonly payments: PaymentsService,
    private readonly cash: CashService,
    private readonly journals: JournalsService,
  ) {}

  onModuleInit(): void {
    this.outbox.register(this);
  }

  async handle(event: DomainEvent, tx: Tx): Promise<void> {
    const p = event.payload as ApprovalEventPayload;
    if (!['PAY', 'CB', 'JV'].includes(p.docType)) return;
    const ok = event.type === ApprovalEvents.Approved;
    const actor = systemActor(event.companyId, p.decidedBy ?? event.actor.userId, event.correlationId, event.actor.roles);
    if (p.docType === 'PAY') await (ok ? this.payments.post(tx, actor, p.docId) : this.payments.reject(tx, actor, p.docId));
    else if (p.docType === 'CB') await (ok ? this.cash.postVoucher(tx, actor, p.docId) : this.cash.rejectVoucher(tx, actor, p.docId));
    else await (ok ? this.journals.post(tx, actor, p.docId) : this.journals.reject(tx, actor, p.docId));
  }
}
