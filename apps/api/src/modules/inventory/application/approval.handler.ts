import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import type { DomainEvent, OutboxHandler } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { ApprovalEvents, type ApprovalEventPayload } from '../../core/approvals/public/events.js';
import { AdjustmentsService } from './adjustments.service.js';

/**
 * ADR-014: the approval engine never calls inventory; inventory reacts to its events.
 * Idempotent — an adjustment that is no longer pending is left alone (events may be delivered twice).
 */
@Injectable()
export class AdjustmentApprovalHandler implements OutboxHandler, OnModuleInit {
  readonly handles = [ApprovalEvents.Approved, ApprovalEvents.Rejected];

  constructor(
    private readonly outbox: OutboxService,
    private readonly adjustments: AdjustmentsService,
  ) {}

  onModuleInit(): void {
    this.outbox.register(this);
  }

  async handle(event: DomainEvent, tx: Tx): Promise<void> {
    const p = event.payload as ApprovalEventPayload;
    if (p.docType !== 'ADJ') return;
    // The posting is done on behalf of the final approver (who appears in the audit log and ledger).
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
    if (event.type === ApprovalEvents.Approved) await this.adjustments.post(tx, actor, p.docId);
    else await this.adjustments.reject(tx, actor, p.docId, p.note ?? null);
  }
}
