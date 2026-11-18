import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { effectivePermissions, type ModuleId } from '@vantor/contracts';
import { PrismaService } from '../prisma/prisma.service.js';
import { AppConfig } from '../../config.js';
import type { Actor } from './actor.js';

export const SESSION_COOKIE = 'sid';
export const CSRF_COOKIE = 'csrf';
export const CSRF_HEADER = 'x-csrf-token';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** How long a company's module switch is cached per API process (changes here clear it at once). */
const MODULES_TTL_MS = 5_000;

/** Server-side sessions (docs/foundation/08 §3). Only the SHA-256 of the token is stored. */
@Injectable()
export class SessionService {
  private readonly modulesOff = new Map<string, { off: ModuleId[]; at: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async create(userId: string, meta: { ip: string | null; userAgent: string | null }) {
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.sessionTtlMs);
    await this.prisma.session.create({
      data: {
        id: sha256(token),
        userId,
        csrfToken,
        expiresAt,
        ip: meta.ip,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });
    return { token, csrfToken, expiresAt };
  }

  async revoke(token: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sha256(token) } });
  }

  /** Revoke every session of a user, optionally keeping one (CORE-R10). Runs in the caller's tx. */
  async revokeAllForUser(
    tx: Pick<PrismaService, 'session'>,
    userId: string,
    keepSessionId?: string,
  ): Promise<number> {
    const r = await tx.session.deleteMany({
      where: { userId, ...(keepSessionId ? { id: { not: keepSessionId } } : {}) },
    });
    return r.count;
  }

  /** Delete expired sessions (TD-5). Returns how many were removed. */
  async purgeExpired(): Promise<number> {
    const r = await this.prisma.session.deleteMany({ where: { expiresAt: { lte: new Date() } } });
    return r.count;
  }

  /** Modules a company switched off (ADR-037), cached briefly; no row = on. */
  async offModules(companyId: string): Promise<ModuleId[]> {
    const hit = this.modulesOff.get(companyId);
    if (hit && Date.now() - hit.at < MODULES_TTL_MS) return hit.off;
    const rows = await this.prisma.companyModule.findMany({ where: { companyId, enabled: false }, select: { module: true } });
    const off = rows.map((r) => r.module as ModuleId);
    this.modulesOff.set(companyId, { off, at: Date.now() });
    return off;
  }

  /** Called after Administrasi › Modul changes, so the very next request sees it. */
  invalidateModules(companyId: string): void {
    this.modulesOff.delete(companyId);
  }

  /** Resolve a cookie token to an Actor, or null if missing/expired/inactive. */
  async resolve(
    token: string,
    ctx: { requestId: string; ip: string | null },
  ): Promise<(Actor & { csrfToken: string }) | null> {
    const session = await this.prisma.session.findUnique({
      where: { id: sha256(token) },
      include: {
        user: {
          include: {
            roles: { include: { role: { include: { permissions: true } } } },
            branches: true,
          },
        },
      },
    });
    if (!session || session.expiresAt <= new Date() || !session.user.isActive) return null;

    const u = session.user;
    // ADR-037 §3: effective permissions = the role's permissions minus those of modules switched off.
    // Everything that reads actor.permissions (guards, AI tools, workspaces, /auth/me) follows.
    const off = await this.offModules(u.companyId);
    const permissions = new Set(
      effectivePermissions(
        u.roles.flatMap((ur) => ur.role.permissions.map((p) => p.permissionKey)),
        (m) => !off.includes(m),
      ),
    );
    return {
      userId: u.id,
      companyId: u.companyId,
      username: u.username,
      fullName: u.fullName,
      roles: u.roles.map((ur) => ur.role.code),
      roleIds: u.roles.map((ur) => ur.role.id),
      permissions,
      branchIds: u.branches.map((b) => b.branchId),
      modulesOff: off,
      sessionId: session.id,
      csrfToken: session.csrfToken,
      requestId: ctx.requestId,
      ip: ctx.ip,
    };
  }

  cookieOptions(expiresAt?: Date) {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.config.isProduction,
      path: '/',
      ...(expiresAt ? { expires: expiresAt } : {}),
    };
  }
}
