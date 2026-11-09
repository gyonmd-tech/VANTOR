import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type {
  AuditListQuery,
  AuditLogDto,
  OutboxEventDto,
  OutboxListQuery,
  Paginated,
  SessionDto,
  SystemOverviewDto,
} from '@vantor/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { AppConfig } from '../../../config.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { SessionService } from '../../../platform/auth/session.service.js';
import type { Actor } from '../../../platform/auth/actor.js';

/**
 * Analitik sistem (ADR-009). The only module allowed to read platform tables directly
 * (outbox_events, audit_log, sessions) and Postgres statistics. Read-mostly; the two write actions
 * (retry event, revoke session) are audited.
 */
@Injectable()
export class SystemService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('System');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly config: AppConfig,
  ) {}

  // TD-5: purge expired sessions hourly (disabled in tests together with the outbox worker).
  onModuleInit(): void {
    if (!this.config.outboxWorker) return;
    this.timer = setInterval(() => {
      this.sessions
        .purgeExpired()
        .then((n) => n > 0 && this.logger.log(`purged ${n} expired sessions`))
        .catch((err: unknown) => this.logger.error({ err }, 'session purge failed'));
    }, 3_600_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async overview(actor: Actor): Promise<SystemOverviewDto> {
    const companyId = actor.companyId;
    const since24h = new Date(Date.now() - 24 * 3_600_000);
    const [pending, failed, processed24h, oldest, totalUsers, activeUsers, activeSessions, pendingApprovals] = await Promise.all([
      this.prisma.outboxEvent.count({ where: { companyId, status: 'PENDING' } }),
      this.prisma.outboxEvent.count({ where: { companyId, status: 'FAILED' } }),
      this.prisma.outboxEvent.count({ where: { companyId, status: 'PROCESSED', processedAt: { gte: since24h } } }),
      this.prisma.outboxEvent.findFirst({ where: { companyId, status: 'PENDING' }, orderBy: { occurredAt: 'asc' }, select: { occurredAt: true } }),
      this.prisma.user.count({ where: { companyId } }),
      this.prisma.user.count({ where: { companyId, isActive: true } }),
      this.prisma.session.count({ where: { expiresAt: { gt: new Date() }, user: { companyId } } }),
      this.prisma.approvalRequest.count({ where: { companyId, status: 'PENDING' } }),
    ]);

    // Logins per day (Jakarta calendar), last 7 days including today, zero-filled.
    const loginRows = await this.prisma.$queryRaw<{ day: string; action: string; n: bigint }[]>`
      SELECT to_char(date_trunc('day', at AT TIME ZONE 'Asia/Jakarta'), 'YYYY-MM-DD') AS day, action, count(*) AS n
      FROM core.audit_log
      WHERE company_id = ${companyId}::uuid AND action IN ('AUTH_LOGIN', 'AUTH_LOGIN_FAILED')
        AND at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') - interval '6 days') AT TIME ZONE 'Asia/Jakarta'
      GROUP BY 1, 2`;
    const logins7d = lastNDaysJakarta(7).map((date) => ({
      date,
      success: Number(loginRows.find((r) => r.day === date && r.action === 'AUTH_LOGIN')?.n ?? 0),
      failed: Number(loginRows.find((r) => r.day === date && r.action === 'AUTH_LOGIN_FAILED')?.n ?? 0),
    }));

    const [db] = await this.prisma.$queryRaw<{ size: bigint; version: string }[]>`
      SELECT pg_database_size(current_database()) AS size, current_setting('server_version') AS version`;
    const tables = await this.prisma.$queryRaw<{ schema: string; name: string; rows: bigint }[]>`
      SELECT schemaname AS schema, relname AS name, n_live_tup AS rows
      FROM pg_stat_user_tables
      WHERE schemaname NOT IN ('public')
      ORDER BY n_live_tup DESC, relname
      LIMIT 30`;

    return {
      generatedAt: new Date().toISOString(),
      outbox: { pending, failed, processed24h, oldestPendingAt: oldest?.occurredAt.toISOString() ?? null },
      users: { total: totalUsers, active: activeUsers, activeSessions },
      logins7d,
      approvals: { pending: pendingApprovals },
      database: {
        sizeBytes: Number(db!.size),
        version: db!.version,
        tables: tables.map((t) => ({ schema: t.schema, name: t.name, approxRows: Number(t.rows) })),
      },
    };
  }

  async events(actor: Actor, q: OutboxListQuery): Promise<Paginated<OutboxEventDto>> {
    const where = { companyId: actor.companyId, status: q.status };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.outboxEvent.findMany({
        where,
        orderBy: { occurredAt: q.status === 'PROCESSED' ? 'desc' : 'asc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.outboxEvent.count({ where }),
    ]);
    return {
      data: rows.map((e) => ({
        id: e.id,
        type: e.type,
        aggregateType: e.aggregateType,
        aggregateId: e.aggregateId,
        status: e.status,
        attempts: e.attempts,
        lastError: e.lastError,
        occurredAt: e.occurredAt.toISOString(),
        processedAt: e.processedAt?.toISOString() ?? null,
        nextAttemptAt: e.nextAttemptAt.toISOString(),
      })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  /** CORE-R16: put a FAILED event back in the queue now. */
  retryEvent(actor: Actor, id: string) {
    return this.prisma.tx(async (tx) => {
      const r = await tx.outboxEvent.updateMany({
        where: { id, companyId: actor.companyId, status: 'FAILED' },
        data: { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null },
      });
      if (r.count === 0) throw new DomainError('CORE_EVENT_NOT_FAILED_CONFLICT', 'Event tidak ditemukan atau tidak berstatus gagal.');
      await this.audit.record(tx, actor, { action: 'RETRY_EVENT', entity: 'core.outbox_event', entityId: id });
    });
  }

  async auditLogs(actor: Actor, q: AuditListQuery): Promise<Paginated<AuditLogDto>> {
    const where: Prisma.AuditLogWhereInput = {
      companyId: actor.companyId,
      ...(q.entity ? { entity: q.entity } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.from || q.to
        ? {
            at: {
              ...(q.from ? { gte: new Date(`${q.from}T00:00:00+07:00`) } : {}),
              ...(q.to ? { lt: new Date(new Date(`${q.to}T00:00:00+07:00`).getTime() + 86_400_000) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, orderBy: { at: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.auditLog.count({ where }),
    ]);
    const actorIds = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
    const users = actorIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true } })
      : [];
    const names = new Map(users.map((u) => [u.id, u.fullName]));
    return {
      data: rows.map((r) => ({
        id: r.id,
        at: r.at.toISOString(),
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        actor: r.actorId ? { id: r.actorId, fullName: names.get(r.actorId) ?? '—' } : null,
        ip: r.ip,
        before: r.before,
        after: r.after,
      })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  async listSessions(actor: Actor): Promise<SessionDto[]> {
    const rows = await this.prisma.session.findMany({
      where: { expiresAt: { gt: new Date() }, user: { companyId: actor.companyId } },
      include: { user: { select: { id: true, username: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((s) => ({
      id: s.id,
      user: s.user,
      ip: s.ip,
      userAgent: s.userAgent,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      isCurrent: s.id === actor.sessionId,
    }));
  }

  revokeSession(actor: Actor, id: string) {
    return this.prisma.tx(async (tx) => {
      const s = await tx.session.findFirst({ where: { id, user: { companyId: actor.companyId } } });
      if (!s) throw new DomainError('CORE_SESSION_NOT_FOUND', 'Sesi tidak ditemukan.');
      if (s.id === actor.sessionId) throw new DomainError('CORE_SESSION_SELF_REVOKE_FORBIDDEN', 'Gunakan tombol Keluar untuk sesi Anda sendiri.');
      await tx.session.delete({ where: { id } });
      await this.audit.record(tx, actor, { action: 'REVOKE_SESSION', entity: 'core.session', entityId: s.userId });
    });
  }
}

function lastNDaysJakarta(n: number): string[] {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' });
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(fmt.format(new Date(Date.now() - i * 86_400_000)));
  return out;
}
