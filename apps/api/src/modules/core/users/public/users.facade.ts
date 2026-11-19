import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import { Prisma } from '../../../../generated/prisma/client.js';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';

const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 15 * 60_000;

type Db = Tx | PrismaService;

/** What other modules may ask the users module: display names for "dibuat oleh" columns. */
@Injectable()
export class UsersFacade {
  async names(db: Db, companyId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = await db.user.findMany({ where: { companyId, id: { in: unique } }, select: { id: true, fullName: true } });
    return new Map(rows.map((u) => [u.id, u.fullName]));
  }

  /** Usernames by id and ids by username (Data Hub columns that name a user, e.g. customer salesman). */
  async usernames(db: Db, companyId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = await db.user.findMany({ where: { companyId, id: { in: unique } }, select: { id: true, username: true } });
    return new Map(rows.map((u) => [u.id, u.username]));
  }

  async idsByUsername(db: Db, companyId: string, usernames: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(usernames.map((u) => u.toLowerCase()))].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = await db.user.findMany({ where: { companyId, username: { in: unique } }, select: { id: true, username: true } });
    return new Map(rows.map((u) => [u.username, u.id]));
  }

  /**
   * M7 override PIN: an active approver of the company with `permission` and access to `branchId`.
   * Five misses lock the PIN for 15 minutes (spec m7 Keamanan). Runs inside the caller's transaction.
   */
  async verifyPin(tx: Tx, input: { companyId: string; username: string; pin: string; permission: string; branchId: string }): Promise<{ id: string; fullName: string }> {
    const u = await tx.user.findFirst({
      where: { companyId: input.companyId, username: input.username.toLowerCase(), isActive: true },
      select: { id: true, fullName: true, profile: true, branches: { select: { branchId: true } }, roles: { select: { role: { select: { permissions: { select: { permissionKey: true } } } } } } },
    });
    const perms = new Set(u?.roles.flatMap((r) => r.role.permissions.map((p) => p.permissionKey)) ?? []);
    const p = u?.profile;
    if (!u || !p?.pinHash || !perms.has(input.permission) || !u.branches.some((b) => b.branchId === input.branchId)) {
      throw new DomainError('CORE_PIN_INVALID', 'Username atau PIN atasan salah');
    }
    if (p.pinLockedUntil && p.pinLockedUntil > new Date()) throw new DomainError('CORE_PIN_LOCKED', `PIN terkunci sampai ${p.pinLockedUntil.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })}`);
    const ok = await verify(p.pinHash, input.pin).catch(() => false);
    if (!ok) {
      const failed = p.pinFailed + 1;
      await tx.userProfile.update({ where: { userId: u.id }, data: failed >= PIN_MAX_FAILS ? { pinFailed: 0, pinLockedUntil: new Date(Date.now() + PIN_LOCK_MS) } : { pinFailed: failed } });
      throw new DomainError('CORE_PIN_INVALID', failed >= PIN_MAX_FAILS ? 'PIN salah 5 kali — terkunci 15 menit' : `Username atau PIN atasan salah (sisa ${PIN_MAX_FAILS - failed} percobaan)`);
    }
    if (p.pinFailed > 0 || p.pinLockedUntil) await tx.userProfile.update({ where: { userId: u.id }, data: { pinFailed: 0, pinLockedUntil: null } });
    return { id: u.id, fullName: u.fullName };
  }

  /** M10 B3 "Buatkan akun": a login for an employee with the given role codes; returns the user id. */
  async createForEmployee(tx: Tx, input: { companyId: string; username: string; fullName: string; password: string; roleCodes: string[]; branchIds: string[] }): Promise<string> {
    const roles = await tx.role.findMany({ where: { code: { in: input.roleCodes } }, select: { id: true } });
    const id = uuidv7();
    try {
      await tx.user.create({
        data: {
          id,
          companyId: input.companyId,
          username: input.username,
          fullName: input.fullName,
          passwordHash: await hash(input.password),
          roles: { create: roles.map((r) => ({ roleId: r.id })) },
          branches: { create: input.branchIds.map((branchId) => ({ branchId })) },
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new DomainError('CORE_DUPLICATE_USERNAME', 'Username sudah dipakai.');
      throw e;
    }
    return id;
  }

  /** A user of the company (for linking an employee to an existing login). */
  async findInCompany(db: Db, companyId: string, userId: string): Promise<{ id: string; username: string; fullName: string } | null> {
    return db.user.findFirst({ where: { id: userId, companyId }, select: { id: true, username: true, fullName: true } });
  }

  /**
   * M10 B6: HR sets the profile to "Cuti" while approved leave covers today and back to "Bertugas"
   * when it ends. A status the person chose themselves (e.g. BREAK) is not overwritten by the reset.
   */
  async setLeaveStatus(db: Db, userId: string, until: string | null): Promise<void> {
    if (until) {
      const statusUntil = new Date(`${until}T00:00:00Z`);
      await db.userProfile.upsert({ where: { userId }, create: { userId, workStatus: 'LEAVE', statusUntil }, update: { workStatus: 'LEAVE', statusUntil } });
    } else await db.userProfile.updateMany({ where: { userId, workStatus: 'LEAVE' }, data: { workStatus: 'ON_DUTY', statusUntil: null } });
  }

  /** Active users holding a role (e.g. SALESMAN for customer assignment). */
  async withRole(db: Db, companyId: string, roleCode: string): Promise<{ id: string; username: string; fullName: string }[]> {
    return db.user.findMany({ where: { companyId, isActive: true, roles: { some: { role: { code: roleCode } } } }, select: { id: true, username: true, fullName: true }, orderBy: { fullName: 'asc' } });
  }

  /** M7b: users of a store who may sell or approve, with their PIN hash (offline pack, ADR-028 §7). */
  async storeUsers(db: Db, companyId: string, branchId: string): Promise<{ id: string; username: string; fullName: string; canSell: boolean; canOverride: boolean; pinHash: string | null; pinSetAt: Date | null }[]> {
    const rows = await db.user.findMany({
      where: { companyId, isActive: true, branches: { some: { branchId } } },
      select: { id: true, username: true, fullName: true, profile: { select: { pinHash: true, pinSetAt: true } }, roles: { select: { role: { select: { permissions: { select: { permissionKey: true } } } } } } },
      orderBy: { fullName: 'asc' },
    });
    return rows
      .map((u) => {
        const perms = new Set(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permissionKey)));
        return { id: u.id, username: u.username, fullName: u.fullName, canSell: perms.has('pos.sale.create'), canOverride: perms.has('pos.override.approve'), pinHash: u.profile?.pinHash ?? null, pinSetAt: u.profile?.pinSetAt ?? null };
      })
      .filter((u) => u.canSell || u.canOverride);
  }

  /** M7b: the Actor of an offline event, rebuilt from the user (no cookie session behind it). */
  async actorOf(db: Db, companyId: string, userId: string, ctx: { requestId: string; ip: string | null }): Promise<Actor | null> {
    const u = await db.user.findFirst({
      where: { id: userId, companyId, isActive: true },
      include: { roles: { include: { role: { include: { permissions: true } } } }, branches: true },
    });
    if (!u) return null;
    return {
      userId: u.id,
      companyId: u.companyId,
      username: u.username,
      fullName: u.fullName,
      roles: u.roles.map((r) => r.role.code),
      roleIds: u.roles.map((r) => r.role.id),
      permissions: new Set(u.roles.flatMap((r) => r.role.permissions.map((p) => p.permissionKey))),
      branchIds: u.branches.map((b) => b.branchId),
      sessionId: 'offline',
      requestId: ctx.requestId,
      ip: ctx.ip,
    };
  }
}
