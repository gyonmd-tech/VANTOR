import { Injectable, OnModuleInit } from '@nestjs/common';
import { LOAN_DOC_TYPE, PAYROLL_DOC_TYPE } from '@vantor/contracts';
import type { Tx } from '../../platform/prisma/prisma.service.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import type { DomainEvent, OutboxHandler } from '../../platform/outbox/domain-event.js';
import type { Actor } from '../../platform/auth/actor.js';
import { ApprovalEvents, type ApprovalEventPayload } from '../core/approvals/public/events.js';
import { PayrollRunsService } from './runs.service.js';
import { PayrollLoansService } from './loans.service.js';
import { HrEvents, type PayrollRequestDecidedPayload } from '../hr/public/office.facade.js';

/** Approval outcomes (approved, rejected, withdrawn in the inbox) for payroll runs (ADR-010 pattern, spec Q6 C). Idempotent per run status. */
@Injectable()
export class PayrollApprovalHandler implements OutboxHandler, OnModuleInit {
  readonly handles = [ApprovalEvents.Approved, ApprovalEvents.Rejected, ApprovalEvents.Cancelled, HrEvents.PayrollRequestDecided];

  constructor(
    private readonly outbox: OutboxService,
    private readonly runs: PayrollRunsService,
    private readonly loans: PayrollLoansService,
  ) {}

  onModuleInit(): void {
    this.outbox.register(this);
  }

  async handle(event: DomainEvent, tx: Tx): Promise<void> {
    const actor0 = event.actor.userId ?? '';
    if (event.type === HrEvents.PayrollRequestDecided) {
      const actor: Actor = { userId: actor0, companyId: event.companyId, username: 'system', fullName: 'Sistem', roles: event.actor.roles, roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: event.correlationId, ip: null };
      return this.loans.onHrDecided(tx, actor, event.payload as PayrollRequestDecidedPayload);
    }
    const p = event.payload as ApprovalEventPayload & { note?: string | null };
    if (p.docType === LOAN_DOC_TYPE) {
      const actor: Actor = { userId: p.decidedBy ?? actor0, companyId: event.companyId, username: 'system', fullName: 'Sistem', roles: event.actor.roles, roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: event.correlationId, ip: null };
      return this.loans.onApproval(tx, actor, p.docId, event.type === ApprovalEvents.Approved ? true : event.type === ApprovalEvents.Rejected ? false : null);
    }
    if (p.docType !== PAYROLL_DOC_TYPE) return;
    const actor: Actor = { userId: p.decidedBy ?? event.actor.userId ?? '', companyId: event.companyId, username: 'system', fullName: 'Sistem', roles: event.actor.roles, roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: event.correlationId, ip: null };
    if (event.type === ApprovalEvents.Approved) await this.runs.approve(tx, actor, p.docId);
    else if (event.type === ApprovalEvents.Rejected) await this.runs.reject(tx, actor, p.docId, p.note ?? null);
    else await this.runs.backToDraft(tx, actor, p.docId);
  }
}
