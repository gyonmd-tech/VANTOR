import { Injectable } from '@nestjs/common';
import { uuidv7 } from '@sinergi/domain-kit';
import type { Tx } from '../prisma/prisma.service.js';
import type { Actor } from '../auth/actor.js';

export type AuditEntry = {
  action: string; // CREATE | UPDATE | POST | CANCEL | AUTH_LOGIN | ...
  entity: string; // e.g. 'core.product'
  entityId?: string;
  before?: unknown;
  after?: unknown;
};

/**
 * Append-only audit trail (docs/foundation/08 §6). Always written inside the business transaction
 * so an audited change and its audit row commit or roll back together.
 */
@Injectable()
export class AuditService {
  async record(
    tx: Tx,
    who: Pick<Actor, 'companyId' | 'userId' | 'ip' | 'requestId'> | { companyId: string; userId: null; ip: string | null; requestId: string | null },
    entry: AuditEntry,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        id: uuidv7(),
        companyId: who.companyId,
        actorId: who.userId,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: toJson(entry.before),
        after: toJson(entry.after),
        ip: who.ip,
        requestId: who.requestId || null,
      },
    });
  }
}

/** Serialize via JSON so Money/Decimal/Date become plain values. */
function toJson(v: unknown) {
  return v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as object);
}
