import { Injectable } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type {
  CreateRoleDto,
  CreateUserDto,
  Paginated,
  PermissionDto,
  RoleDto,
  UpdateRoleDto,
  UpdateUserDto,
  UserDto,
  UserListQuery,
} from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import { SessionService } from '../../../../platform/auth/session.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { OrganizationFacade } from '../../organization/public/organization.facade.js';
import { ALL_PERMISSIONS } from '../../../permissions.js';
import {
  SUPER_ROLE_CODE,
  assertKnownPermissions,
  assertRoleDeletable,
  assertRoleEditable,
  assertSelfEditAllowed,
  mustRevokeSessions,
} from '../domain/user-rules.js';

const userInclude = {
  roles: { include: { role: { select: { id: true, code: true, name: true } } } },
  branches: { include: { branch: { select: { id: true, code: true, name: true } } } },
  _count: { select: { sessions: true } }, // expired sessions are purged hourly (TD-5)
} satisfies Prisma.UserInclude;

type UserRow = Prisma.UserGetPayload<{ include: typeof userInclude }>;

@Injectable()
export class UsersService {
  private readonly knownPermissions = new Set(ALL_PERMISSIONS.map((p) => p.key));

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly org: OrganizationFacade,
  ) {}

  // ─── Users ────────────────────────────────────────────────────────────

  async list(actor: Actor, q: UserListQuery): Promise<Paginated<UserDto>> {
    const where: Prisma.UserWhereInput = {
      companyId: actor.companyId,
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.roleId ? { roles: { some: { roleId: q.roleId } } } : {}),
      ...(q.q
        ? {
            OR: [
              { username: { contains: q.q, mode: 'insensitive' } },
              { fullName: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: userInclude,
        orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { data: rows.map(toUserDto), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async get(actor: Actor, id: string): Promise<UserDto> {
    return toUserDto(await this.mustGetUser(this.prisma, actor, id));
  }

  create(actor: Actor, dto: CreateUserDto): Promise<UserDto> {
    return this.prisma.tx(async (tx) => {
      await this.assertRolesAndBranches(tx, actor, dto.roleIds, dto.branchIds);
      const id = uuidv7();
      try {
        await tx.user.create({
          data: {
            id,
            companyId: actor.companyId,
            username: dto.username,
            fullName: dto.fullName,
            passwordHash: await hash(dto.password),
            roles: { create: dto.roleIds.map((roleId) => ({ roleId })) },
            branches: { create: dto.branchIds.map((branchId) => ({ branchId })) },
          },
        });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new DomainError('CORE_DUPLICATE_USERNAME', 'Username sudah dipakai.');
        }
        throw e;
      }
      const user = toUserDto(await this.mustGetUser(tx, actor, id));
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'core.user', entityId: id, after: user });
      return user;
    });
  }

  update(actor: Actor, id: string, dto: UpdateUserDto): Promise<UserDto> {
    return this.prisma.tx(async (tx) => {
      const before = await this.mustGetUser(tx, actor, id);
      const adminRoleId = await this.adminRoleId(tx);
      const target = { id, isActive: before.isActive, roleIds: before.roles.map((r) => r.roleId) };
      assertSelfEditAllowed(actor.userId, target, dto, adminRoleId);
      if (dto.roleIds || dto.branchIds) {
        await this.assertRolesAndBranches(tx, actor, dto.roleIds ?? [], dto.branchIds ?? []);
      }

      await tx.user.update({
        where: { id },
        data: {
          ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
      if (dto.roleIds) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: dto.roleIds.map((roleId) => ({ userId: id, roleId })) });
      }
      if (dto.branchIds) {
        await tx.userBranchAccess.deleteMany({ where: { userId: id } });
        await tx.userBranchAccess.createMany({ data: dto.branchIds.map((branchId) => ({ userId: id, branchId })) });
      }
      let revoked = 0;
      if (mustRevokeSessions(target, dto)) revoked = await this.sessions.revokeAllForUser(tx, id);

      const after = toUserDto(await this.mustGetUser(tx, actor, id));
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'core.user',
        entityId: id,
        before: toUserDto(before),
        after: { ...after, revokedSessions: revoked },
      });
      return after;
    });
  }

  resetPassword(actor: Actor, id: string, password: string): Promise<void> {
    return this.prisma.tx(async (tx) => {
      await this.mustGetUser(tx, actor, id);
      await tx.user.update({ where: { id }, data: { passwordHash: await hash(password) } });
      const revoked = await this.sessions.revokeAllForUser(tx, id); // CORE-R10
      await this.audit.record(tx, actor, {
        action: 'RESET_PASSWORD',
        entity: 'core.user',
        entityId: id,
        after: { revokedSessions: revoked },
      });
    });
  }

  // ─── Roles ────────────────────────────────────────────────────────────

  async listRoles(): Promise<RoleDto[]> {
    const rows = await this.prisma.role.findMany({
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: { permissions: true, _count: { select: { users: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      permissions: r.permissions.map((p) => p.permissionKey).sort(),
      userCount: r._count.users,
    }));
  }

  listPermissions(): PermissionDto[] {
    return ALL_PERMISSIONS.map((p) => ({ key: p.key, description: p.description }));
  }

  createRole(actor: Actor, dto: CreateRoleDto) {
    return this.prisma.tx(async (tx) => {
      const permissions = assertKnownPermissions(dto.permissions, this.knownPermissions);
      const id = uuidv7();
      try {
        await tx.role.create({
          data: {
            id,
            code: dto.code,
            name: dto.name,
            description: dto.description,
            permissions: { create: permissions.map((permissionKey) => ({ permissionKey })) },
          },
        });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new DomainError('CORE_DUPLICATE_ROLE_CODE', 'Kode peran sudah dipakai.');
        }
        throw e;
      }
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'core.role', entityId: id, after: { ...dto, permissions } });
      return { id };
    });
  }

  updateRole(actor: Actor, id: string, dto: UpdateRoleDto) {
    return this.prisma.tx(async (tx) => {
      const role = await tx.role.findUnique({ where: { id }, include: { permissions: true } });
      if (!role) throw new DomainError('CORE_ROLE_NOT_FOUND', 'Peran tidak ditemukan.');
      assertRoleEditable(role);
      const before = { name: role.name, description: role.description, permissions: role.permissions.map((p) => p.permissionKey).sort() };
      await tx.role.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
        },
      });
      let permissions = before.permissions;
      if (dto.permissions) {
        permissions = assertKnownPermissions(dto.permissions, this.knownPermissions);
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        await tx.rolePermission.createMany({ data: permissions.map((permissionKey) => ({ roleId: id, permissionKey })) });
      }
      await this.audit.record(tx, actor, {
        action: 'UPDATE',
        entity: 'core.role',
        entityId: id,
        before,
        after: { name: dto.name ?? role.name, description: dto.description ?? role.description, permissions },
      });
      return { id };
    });
  }

  deleteRole(actor: Actor, id: string) {
    return this.prisma.tx(async (tx) => {
      const role = await tx.role.findUnique({
        where: { id },
        include: { _count: { select: { users: true, approvalRules: true } } },
      });
      if (!role) throw new DomainError('CORE_ROLE_NOT_FOUND', 'Peran tidak ditemukan.');
      assertRoleDeletable(role, { users: role._count.users, rules: role._count.approvalRules });
      await tx.role.delete({ where: { id } });
      await this.audit.record(tx, actor, { action: 'DELETE', entity: 'core.role', entityId: id, before: { code: role.code, name: role.name } });
    });
  }

  // ─── helpers ──────────────────────────────────────────────────────────

  private async mustGetUser(db: Tx | PrismaService, actor: Actor, id: string): Promise<UserRow> {
    const u = await db.user.findFirst({ where: { id, companyId: actor.companyId }, include: userInclude });
    if (!u) throw new DomainError('CORE_USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
    return u;
  }

  private async adminRoleId(tx: Tx): Promise<string> {
    const r = await tx.role.findUnique({ where: { code: SUPER_ROLE_CODE }, select: { id: true } });
    return r?.id ?? '';
  }

  private async assertRolesAndBranches(tx: Tx, actor: Actor, roleIds: string[], branchIds: string[]) {
    if (roleIds.length > 0) {
      const n = await tx.role.count({ where: { id: { in: roleIds } } });
      if (n !== new Set(roleIds).size) throw new DomainError('CORE_ROLE_NOT_FOUND', 'Ada peran yang tidak ditemukan.');
    }
    if (!(await this.org.allBelong(tx, actor.companyId, branchIds))) {
      throw new DomainError('CORE_BRANCH_NOT_FOUND', 'Ada cabang yang tidak ditemukan.');
    }
  }
}

function toUserDto(u: UserRow): UserDto {
  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    roles: u.roles.map((r) => r.role).sort((a, b) => a.name.localeCompare(b.name)),
    branches: u.branches.map((b) => b.branch).sort((a, b) => a.code.localeCompare(b.code)),
    activeSessions: u._count.sessions,
    createdAt: u.createdAt.toISOString(),
  };
}
