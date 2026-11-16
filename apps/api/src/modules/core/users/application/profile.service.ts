import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { DomainError } from '@vantor/domain-kit';
import {
  DEFAULT_NOTIFY,
  defaultIdentity,
  type ActivityDto,
  type IdentityColor,
  type Motif,
  type MyProfileDto,
  type NotifyPrefs,
  type PinSetInput,
  type ProfileInput,
  type UserCardDto,
  type WorkStatus,
  type WorkspacePrefDto,
} from '@vantor/contracts';
import { PrismaService } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { ApprovalFacade } from '../../approvals/public/approval.facade.js';

const ENTITY_LABELS: Record<string, string> = {
  'sales.order': 'Sales order',
  'sales.delivery': 'Surat jalan',
  'sales.receipt': 'Pelunasan',
  'sales.deposit': 'Setoran',
  'sales.return': 'Retur penjualan',
  'purchasing.order': 'Purchase order',
  'purchasing.request': 'Permintaan pembelian',
  'purchasing.receipt': 'Penerimaan barang',
  'purchasing.invoice': 'Tagihan supplier',
  'purchasing.return': 'Retur pembelian',
  'inventory.transfer': 'Transfer stok',
  'inventory.count': 'Stock opname',
  'inventory.adjustment': 'Penyesuaian stok',
  'accounting.payment': 'Pembayaran supplier',
  'accounting.cash_voucher': 'Bukti kas/bank',
  'accounting.manual_journal': 'Jurnal manual',
  'core.approval': 'Approval',
  'core.user_profile': 'Profil',
  'core.auth': 'Masuk',
  'pos.sale': 'Transaksi kasir',
  'pos.return': 'Retur kasir',
  'pos.session': 'Sesi kasir',
};
const ACTION_LABELS: Record<string, string> = { CREATE: 'Membuat', UPDATE: 'Mengubah', SUBMIT: 'Mengajukan', POST: 'Memposting', APPROVE: 'Menyetujui', REJECT: 'Menolak', DECIDE: 'Memutuskan', CANCEL: 'Membatalkan', CLOSE: 'Menutup', DEPART: 'Memberangkatkan', CONFIRM: 'Mengonfirmasi', RECEIVE: 'Menerima', AUTH_LOGIN: 'Masuk' };
const MAX_BYTES = { photo: 400_000, banner: 900_000 };
const monthStart = (d: Date, back = 0) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1) - 7 * 3600_000);

type ProfileRow = { motif: string | null; color: string | null; photoVersion: number; bannerVersion: number; photo?: unknown; banner?: unknown; workStatus: string; statusUntil: Date | null };

/** Own profile & colleague cards (design 07–09). Photos are small resized images kept in the row. */
@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalFacade,
  ) {}

  private card(u: { id: string; fullName: string; username: string; roles: { role: { name: string } }[]; branches: { branch: { code: string } }[] }, p: ProfileRow | null): UserCardDto {
    const def = defaultIdentity(u.id);
    return {
      id: u.id,
      fullName: u.fullName,
      username: u.username,
      roleName: u.roles[0]?.role.name ?? null,
      branchCodes: u.branches.map((b) => b.branch.code).sort(),
      motif: (p?.motif as Motif | null) ?? def.motif,
      color: (p?.color as IdentityColor | null) ?? def.color,
      photoUrl: p && p.photoVersion > 0 ? `/api/v1/users/${u.id}/photo?v=${p.photoVersion}` : null,
      bannerUrl: p && p.bannerVersion > 0 ? `/api/v1/users/${u.id}/banner?v=${p.bannerVersion}` : null,
      workStatus: (p?.workStatus as WorkStatus | undefined) ?? 'ON_DUTY',
      statusUntil: p?.statusUntil ? p.statusUntil.toISOString().slice(0, 10) : null,
    };
  }

  private readonly cardSelect = {
    id: true,
    fullName: true,
    username: true,
    roles: { select: { role: { select: { name: true } } } },
    branches: { select: { branch: { select: { code: true } } } },
    profile: { select: { motif: true, color: true, photoVersion: true, bannerVersion: true, workStatus: true, statusUntil: true } },
  } as const;

  async cards(actor: Actor, ids: string[]): Promise<UserCardDto[]> {
    const rows = await this.prisma.user.findMany({ where: { companyId: actor.companyId, id: { in: [...new Set(ids)].slice(0, 200) } }, select: this.cardSelect });
    return rows.map((u) => this.card(u, u.profile));
  }

  async me(actor: Actor): Promise<MyProfileDto> {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { ...this.cardSelect, lastLoginAt: true, roles: { select: { role: { select: { name: true, code: true } } } }, branches: { select: { branch: { select: { id: true, code: true, name: true } } } }, profile: true },
    });
    const now = new Date();
    const thisMonth = monthStart(now);
    const lastMonth = monthStart(now, 1);
    const docs = await this.prisma.$queryRaw<{ cur: bigint; prev: bigint; days: bigint }[]>`
      SELECT COUNT(*) FILTER (WHERE at >= ${thisMonth} AND action IN ('CREATE','SUBMIT','POST','CONFIRM','RECEIVE','DEPART')) AS cur,
             COUNT(*) FILTER (WHERE at >= ${lastMonth} AND at < ${thisMonth} AND action IN ('CREATE','SUBMIT','POST','CONFIRM','RECEIVE','DEPART')) AS prev,
             COUNT(DISTINCT (at AT TIME ZONE 'Asia/Jakarta')::date) FILTER (WHERE at >= ${thisMonth}) AS days
      FROM core.audit_log WHERE company_id = ${actor.companyId}::uuid AND actor_id = ${actor.userId}::uuid AND at >= ${lastMonth}`;
    const decisions = await this.approvals.decisionStats(this.prisma, actor.companyId, actor.userId, thisMonth);
    const sessions = await this.prisma.session.findMany({ where: { userId: actor.userId, expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' }, take: 10 });
    const p = u.profile;
    return {
      card: this.card(u, p),
      roles: u.roles.map((r) => ({ code: r.role.code, name: r.role.name })),
      branches: u.branches.map((b) => b.branch).sort((a, b) => a.code.localeCompare(b.code)),
      permissionCount: actor.permissions.size,
      motto: p?.motto ?? null,
      phone: p?.phone ?? null,
      skills: p?.skills ?? [],
      joinedAt: p?.joinedAt ? p.joinedAt.toISOString().slice(0, 10) : null,
      notify: { ...DEFAULT_NOTIFY, ...((p?.notify as Partial<NotifyPrefs> | null) ?? {}) },
      stats: {
        docsThisMonth: Number(docs[0]?.cur ?? 0),
        docsLastMonth: Number(docs[0]?.prev ?? 0),
        approvalsDecided: decisions.count,
        approvalAvgHours: decisions.avgHours === null ? null : Math.round(decisions.avgHours * 10) / 10,
        activeDays: Number(docs[0]?.days ?? 0),
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      },
      sessions: sessions.map((s) => ({ id: s.id.slice(0, 16), ip: s.ip, userAgent: s.userAgent, createdAt: s.createdAt.toISOString(), current: s.id === actor.sessionId })),
      pin: { allowed: actor.permissions.has('pos.override.approve') || actor.permissions.has('pos.sale.create'), set: !!p?.pinHash, setAt: p?.pinSetAt?.toISOString() ?? null },
    };
  }

  async activity(actor: Actor, take = 15): Promise<ActivityDto[]> {
    const rows = await this.prisma.auditLog.findMany({ where: { companyId: actor.companyId, actorId: actor.userId }, orderBy: { at: 'desc' }, take });
    return rows.map((r) => {
      const after = (r.after ?? {}) as Record<string, unknown>;
      const docNo = typeof after.docNo === 'string' ? after.docNo : null;
      return { id: r.id, at: r.at.toISOString(), action: r.action, entity: r.entity, label: r.action === 'AUTH_LOGIN' ? 'Masuk ke Vantor' : `${ACTION_LABELS[r.action] ?? r.action} ${(ENTITY_LABELS[r.entity] ?? r.entity).toLowerCase()}`, docNo };
    });
  }

  /** ADR-032: the workspace preference (server side, so it follows the person to other devices). */
  async workspace(actor: Actor): Promise<WorkspacePrefDto> {
    const p = await this.prisma.userProfile.findUnique({ where: { userId: actor.userId }, select: { lastWorkspace: true, openLastOnLogin: true } });
    return { lastWorkspace: (p?.lastWorkspace as WorkspacePrefDto['lastWorkspace']) ?? null, openLastOnLogin: p?.openLastOnLogin ?? true };
  }

  async setWorkspace(actor: Actor, dto: { lastWorkspace?: string | null; openLastOnLogin?: boolean }): Promise<WorkspacePrefDto> {
    const data: Record<string, unknown> = {};
    if (dto.lastWorkspace !== undefined) data.lastWorkspace = dto.lastWorkspace;
    if (dto.openLastOnLogin !== undefined) data.openLastOnLogin = dto.openLastOnLogin;
    if (Object.keys(data).length) await this.upsert(actor.userId, data);
    return this.workspace(actor);
  }

  private upsert(userId: string, data: Record<string, unknown>) {
    return this.prisma.userProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }

  async update(actor: Actor, dto: ProfileInput & { skills: string[]; workStatus: WorkStatus }): Promise<MyProfileDto> {
    await this.prisma.tx(async (tx) => {
      await tx.userProfile.upsert({
        where: { userId: actor.userId },
        create: { userId: actor.userId, motto: dto.motto ?? null, phone: dto.phone ?? null, skills: dto.skills, workStatus: dto.workStatus, statusUntil: dto.statusUntil ? new Date(`${dto.statusUntil}T00:00:00Z`) : null },
        update: { motto: dto.motto ?? null, phone: dto.phone ?? null, skills: dto.skills, workStatus: dto.workStatus, statusUntil: dto.statusUntil ? new Date(`${dto.statusUntil}T00:00:00Z`) : null },
      });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'core.user_profile', entityId: actor.userId, after: { motto: dto.motto, skills: dto.skills, workStatus: dto.workStatus } });
    });
    return this.me(actor);
  }

  async appearance(actor: Actor, dto: { motif: Motif; color: IdentityColor }): Promise<MyProfileDto> {
    await this.upsert(actor.userId, { motif: dto.motif, color: dto.color });
    return this.me(actor);
  }

  async notify(actor: Actor, dto: NotifyPrefs): Promise<MyProfileDto> {
    await this.upsert(actor.userId, { notify: dto });
    return this.me(actor);
  }

  /** Store a resized image (photo 1:1, banner 4:1) after checking type & size. */
  async setImage(actor: Actor, kind: 'photo' | 'banner', dataUrl: string | null): Promise<MyProfileDto> {
    if (dataUrl === null) {
      await this.upsert(actor.userId, kind === 'photo' ? { photo: null, photoType: null, photoVersion: 0 } : { banner: null, bannerType: null, bannerVersion: 0 });
      return this.me(actor);
    }
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl);
    if (!m) throw new DomainError('CORE_IMAGE_INVALID', 'Format gambar tidak didukung (JPG, PNG, WebP)');
    const bytes = Buffer.from(m[2]!, 'base64');
    if (bytes.length > MAX_BYTES[kind]) throw new DomainError('CORE_IMAGE_TOO_LARGE', 'Gambar terlalu besar');
    // Magic bytes must match the declared type (no SVG/HTML smuggled as an image).
    const sig = bytes.subarray(0, 12);
    const ok = (m[1] === 'image/jpeg' && sig[0] === 0xff && sig[1] === 0xd8) || (m[1] === 'image/png' && sig[0] === 0x89 && sig[1] === 0x50) || (m[1] === 'image/webp' && sig.subarray(8, 12).toString('ascii') === 'WEBP');
    if (!ok) throw new DomainError('CORE_IMAGE_INVALID', 'Isi file bukan gambar yang valid');
    const cur = await this.prisma.userProfile.findUnique({ where: { userId: actor.userId }, select: { photoVersion: true, bannerVersion: true } });
    const data =
      kind === 'photo'
        ? { photo: new Uint8Array(bytes), photoType: m[1], photoVersion: (cur?.photoVersion ?? 0) + 1 }
        : { banner: new Uint8Array(bytes), bannerType: m[1], bannerVersion: (cur?.bannerVersion ?? 0) + 1 };
    await this.upsert(actor.userId, data);
    return this.me(actor);
  }

  async image(actor: Actor, userId: string, kind: 'photo' | 'banner'): Promise<{ bytes: Buffer; type: string } | null> {
    const p = await this.prisma.userProfile.findFirst({ where: { userId, user: { companyId: actor.companyId } }, select: { photo: true, photoType: true, banner: true, bannerType: true } });
    const bytes = kind === 'photo' ? p?.photo : p?.banner;
    const type = kind === 'photo' ? p?.photoType : p?.bannerType;
    return bytes && type ? { bytes: Buffer.from(bytes), type } : null;
  }

  /** Sign out one of my other devices (by the id prefix shown in the profile). */
  /** M7: the store head's approval PIN; M7b: also the cashier's offline sign-in PIN (re-enter the password first). */
  async setPin(actor: Actor, dto: PinSetInput): Promise<MyProfileDto> {
    if (!actor.permissions.has('pos.override.approve') && !actor.permissions.has('pos.sale.create')) throw new DomainError('CORE_PIN_FORBIDDEN', 'PIN hanya untuk kasir dan Kepala Toko');
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { passwordHash: true } });
    if (!(await verify(u.passwordHash, dto.currentPassword).catch(() => false))) throw new DomainError('CORE_PIN_PASSWORD', 'Kata sandi salah');
    await this.upsert(actor.userId, { pinHash: await hash(dto.pin), pinFailed: 0, pinLockedUntil: null, pinSetAt: new Date() });
    await this.prisma.tx((tx) => this.audit.record(tx, actor, { action: 'SET_PIN', entity: 'core.user_profile', entityId: actor.userId }));
    return this.me(actor);
  }

  async revokeSession(actor: Actor, idPrefix: string): Promise<void> {
    const s = await this.prisma.session.findFirst({ where: { userId: actor.userId, id: { startsWith: idPrefix } } });
    if (!s) throw new DomainError('CORE_SESSION_NOT_FOUND', 'Sesi tidak ditemukan');
    if (s.id === actor.sessionId) throw new DomainError('CORE_SESSION_CURRENT', 'Untuk sesi ini, pakai tombol Keluar');
    await this.prisma.session.delete({ where: { id: s.id } });
  }
}
