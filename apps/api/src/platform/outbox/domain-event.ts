import { uuidv7, clock } from '@vantor/domain-kit';
import type { Actor } from '../auth/actor.js';

/**
 * Standard event envelope (docs/foundation/11 §6, ADR-005). Every module event uses this shape so
 * Accounting, notifications, SSE and the 3D Office can consume it without knowing the module.
 */
export type DomainEvent<TPayload = Record<string, unknown>> = {
  id: string;
  type: string;
  occurredAt: string;
  companyId: string;
  branchId: string | null;
  actor: { userId: string | null; roles: string[] };
  aggregate: { type: string; id: string; documentNo?: string };
  summary: Record<string, string | number | boolean | null>;
  correlationId: string;
  payload: TPayload;
};

export function makeEvent<T>(
  actor: Actor,
  e: Pick<DomainEvent<T>, 'type' | 'aggregate' | 'summary' | 'payload'> & {
    branchId?: string | null;
    occurredAt?: Date;
  },
): DomainEvent<T> {
  return {
    id: uuidv7(),
    type: e.type,
    occurredAt: (e.occurredAt ?? clock.now()).toISOString(),
    companyId: actor.companyId,
    branchId: e.branchId ?? null,
    actor: { userId: actor.userId, roles: actor.roles },
    aggregate: e.aggregate,
    summary: e.summary,
    correlationId: actor.requestId || uuidv7(),
    payload: e.payload,
  };
}

/** A consumer of outbox events. Must be idempotent: it may be called more than once per event. */
export interface OutboxHandler {
  /** Event types handled, or '*' for all. */
  readonly handles: string[] | '*';
  handle(event: DomainEvent, tx: import('../prisma/prisma.service.js').Tx): Promise<void>;
}
