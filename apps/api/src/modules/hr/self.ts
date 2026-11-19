import { DomainError } from '@vantor/domain-kit';
import type { ApprovalStep, HrRequestDto, HrRequestKind, HrRequestStatus } from '@vantor/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService, Tx } from '../../platform/prisma/prisma.service.js';
import type { Actor } from '../../platform/auth/actor.js';

/** The employee record behind the signed-in account (Absensi always works on "me"). */
export async function selfEmployee(db: Tx | PrismaService, actor: Actor) {
  const e = await db.hrEmployee.findFirst({ where: { companyId: actor.companyId, userId: actor.userId, active: true } });
  if (!e) throw new DomainError('HR_SELF_NOT_LINKED_FORBIDDEN', 'Akunmu belum tersambung ke data karyawan. Hubungi HR.');
  return e;
}

export type ReqRow = { id: string; kind: string; employeeId: string; status: string; reason: string | null; payload: Prisma.JsonValue; steps: Prisma.JsonValue; createdAt: Date };

export const toRequest = (r: ReqRow, who?: { name: string; job: string }): HrRequestDto => {
  // A data change keeps the new value sealed (or plain for phone/email) out of every response.
  const { sealed: _s, plain: _p, ...payload } = (r.payload ?? {}) as Record<string, unknown>;
  return {
  id: r.id,
  kind: r.kind as HrRequestKind,
  employeeId: r.employeeId,
  createdAt: r.createdAt.toISOString(),
  status: r.status as HrRequestStatus,
  steps: r.steps as unknown as ApprovalStep[],
  reason: r.reason,
  ...payload,
  ...(who ? { employeeName: who.name, employeeJob: who.job } : {}),
  };
};
