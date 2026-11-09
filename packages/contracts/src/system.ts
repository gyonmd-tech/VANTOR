import { z } from 'zod';

export type SystemOverviewDto = {
  generatedAt: string;
  outbox: { pending: number; failed: number; processed24h: number; oldestPendingAt: string | null };
  users: { total: number; active: number; activeSessions: number };
  logins7d: { date: string; success: number; failed: number }[];
  approvals: { pending: number };
  database: {
    sizeBytes: number;
    version: string;
    tables: { schema: string; name: string; approxRows: number }[];
  };
};

export const outboxListQuerySchema = z.object({
  status: z.enum(['PENDING', 'FAILED', 'PROCESSED']).default('FAILED'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type OutboxListQuery = z.output<typeof outboxListQuerySchema>;

export type OutboxEventDto = {
  id: string;
  type: string;
  aggregateType: string;
  aggregateId: string;
  status: string;
  attempts: number;
  lastError: string | null;
  occurredAt: string;
  processedAt: string | null;
  nextAttemptAt: string;
};

export const auditListQuerySchema = z.object({
  entity: z.string().trim().max(64).optional(),
  action: z.string().trim().max(48).optional(),
  actorId: z.uuid().optional(),
  entityId: z.string().trim().max(64).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export type AuditListQuery = z.output<typeof auditListQuerySchema>;

export type AuditLogDto = {
  id: string;
  at: string;
  action: string;
  entity: string;
  entityId: string | null;
  actor: { id: string; fullName: string } | null;
  ip: string | null;
  before: unknown;
  after: unknown;
};

export type SessionDto = {
  id: string; // session hash prefix only, never the token
  user: { id: string; username: string; fullName: string };
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
};
