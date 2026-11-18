import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { DomainError } from '@vantor/domain-kit';
import type { ChangeOwnPasswordInput, LoginInput, MeResponse } from '@vantor/contracts';
import { PrismaService } from '../../../../platform/prisma/prisma.service.js';
import { SessionService } from '../../../../platform/auth/session.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { LoginThrottle } from '../domain/login-throttle.js';

// Verifying against a real hash when the user does not exist keeps response time similar,
// so attackers cannot enumerate usernames by timing.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hash(randomBytes(16).toString('hex')));

@Injectable()
export class AuthService {
  private readonly throttle = new LoginThrottle();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async login(input: LoginInput, meta: { ip: string | null; userAgent: string | null; requestId: string }) {
    const key = `${input.username.toLowerCase()}|${meta.ip ?? '-'}`;
    if (this.throttle.isBlocked(key)) throw this.locked(key);

    const user = await this.prisma.user.findUnique({ where: { username: input.username } });
    const valid = await verify(user?.passwordHash ?? (await getDummyHash()), input.password).catch(() => false);

    if (!user || !valid || !user.isActive) {
      this.throttle.recordFailure(key);
      if (user) {
        await this.prisma.tx((tx) =>
          this.audit.record(tx, { companyId: user.companyId, userId: null, ip: meta.ip, requestId: meta.requestId }, {
            action: 'AUTH_LOGIN_FAILED',
            entity: 'core.user',
            entityId: user.id,
          }),
        );
      }
      // Same message whether the username or the password was wrong; attempts are counted per username+IP.
      if (this.throttle.isBlocked(key)) throw this.locked(key);
      const attemptsLeft = this.throttle.attemptsLeft(key);
      throw new DomainError('AUTH_INVALID_CREDENTIALS', `Username atau kata sandi salah. Sisa ${attemptsLeft} percobaan sebelum dikunci sementara.`, { attemptsLeft });
    }

    this.throttle.reset(key);
    const session = await this.sessions.create(user.id, meta);
    await this.prisma.tx(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
      await this.audit.record(tx, { companyId: user.companyId, userId: user.id, ip: meta.ip, requestId: meta.requestId }, {
        action: 'AUTH_LOGIN',
        entity: 'core.user',
        entityId: user.id,
      });
    });
    return session;
  }

  private locked(key: string) {
    const retryAfterSec = Math.ceil(this.throttle.retryAfterMs(key) / 1000);
    const min = Math.max(1, Math.ceil(retryAfterSec / 60));
    return new DomainError('AUTH_RATE_LIMITED', `Terlalu banyak percobaan. Coba lagi dalam ${min} menit.`, { retryAfterSec });
  }

  /** A5: change own password; other sessions are revoked, the current one stays (CORE-R10). */
  async changePassword(actor: Actor, input: ChangeOwnPasswordInput): Promise<{ revokedSessions: number }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    const ok = await verify(user.passwordHash, input.currentPassword).catch(() => false);
    if (!ok) throw new DomainError('AUTH_WRONG_CURRENT_PASSWORD', 'Password saat ini salah.');
    return this.prisma.tx(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hash(input.newPassword) } });
      const revokedSessions = await this.sessions.revokeAllForUser(tx, user.id, actor.sessionId);
      await this.audit.record(tx, actor, {
        action: 'CHANGE_PASSWORD',
        entity: 'core.user',
        entityId: user.id,
        after: { revokedSessions },
      });
      return { revokedSessions };
    });
  }

  logout(token: string): Promise<void> {
    return this.sessions.revoke(token);
  }

  toMe(actor: Actor): MeResponse {
    return {
      id: actor.userId,
      username: actor.username,
      fullName: actor.fullName,
      roles: actor.roles,
      permissions: [...actor.permissions].sort(),
      branchIds: actor.branchIds,
      modulesOff: actor.modulesOff ?? [],
    };
  }
}
