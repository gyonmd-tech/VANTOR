import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  HR_ROLES,
  hrRoleFromCodes,
  maskNik,
  maskTail,
  P,
  revealSchema,
  SENSITIVE_FIELDS,
  sensitiveAccess,
  type AccessLogDto,
  type EmployeeSensitive,
  type HrRole,
  type PtkpCode,
  type RevealDto,
  type RevealInput,
  type SensitiveField,
  type SensitiveKind,
} from '@vantor/contracts';
import { AppConfig } from '../../config.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { open, seal } from '../../platform/crypto/secret-box.js';
import type { Actor } from '../../platform/auth/actor.js';

/** The plain values behind one employee's sensitive row. */
export type SensitivePlain = { nik: string; npwp: string | null; bankName: string; bankAccount: string; address: string; ptkp: string };

/** Column encryption & NIK lookup hash (ADR-040 §2). */
@Injectable()
export class HrCrypto {
  constructor(private readonly config: AppConfig) {}
  private key(): string {
    if (!this.config.hrDataKey) throw new DomainError('HR_KEY_MISSING', 'Kunci data HR (HR_DATA_KEY) belum diatur di server.');
    return this.config.hrDataKey;
  }
  seal(plain: string): string {
    return seal(plain, this.key());
  }
  open(sealed: string): string {
    return open(sealed, this.key());
  }
  /** HMAC of a normalised NIK, so "already used?" works without decrypting anything. */
  nikHash(nik: string): string {
    return createHmac('sha256', this.key()).update(nik.replace(/\D/g, '')).digest('hex');
  }
}

/**
 * HR-R01 on the server: sensitive data is stored sealed, shown masked, and opened in full one field
 * at a time — with a reason where the role needs one — and every full view is logged.
 */
@Injectable()
export class HrSensitiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: HrCrypto,
  ) {}

  /** Create or replace an employee's sensitive row (used by B3's employee API and Data Hub). */
  async write(tx: Tx, companyId: string, employeeId: string, p: SensitivePlain): Promise<void> {
    const data = {
      companyId,
      nikEnc: this.crypto.seal(p.nik),
      nikHash: this.crypto.nikHash(p.nik),
      npwpEnc: p.npwp ? this.crypto.seal(p.npwp) : null,
      bankName: p.bankName,
      bankAccountEnc: this.crypto.seal(p.bankAccount),
      addressEnc: this.crypto.seal(p.address),
      ptkp: p.ptkp,
      updatedAt: new Date(),
    };
    await tx.hrEmployeeSensitive.upsert({ where: { employeeId }, create: { employeeId, ...data }, update: data });
  }

  sealValue(plain: string): string {
    return this.crypto.seal(plain);
  }
  openValue(sealed: string): string {
    return this.crypto.open(sealed);
  }

  /** One approved personal-data change (Data saya → HR): address or salary account. */
  async updateField(tx: Tx, employeeId: string, field: 'address' | 'bankAccount', value: string): Promise<void> {
    const data = field === 'address' ? { addressEnc: this.crypto.seal(value) } : { bankAccountEnc: this.crypto.seal(value) };
    const r = await tx.hrEmployeeSensitive.updateMany({ where: { employeeId }, data: { ...data, updatedAt: new Date() } });
    if (!r.count) throw new DomainError('HR_SENSITIVE_MISSING', 'Data pribadi karyawan ini belum lengkap — minta HR melengkapinya dulu.');
  }

  /** Employees in the company whose NIK matches (re-hire check), without opening any value. */
  async findByNik(companyId: string, nik: string): Promise<string[]> {
    const rows = await this.prisma.hrEmployeeSensitive.findMany({ where: { companyId, nikHash: this.crypto.nikHash(nik) }, select: { employeeId: true } });
    return rows.map((r) => r.employeeId);
  }

  /** The masked view every response uses (never the full value). */
  /** Masked sensitive data for many employees at once (lists); missing rows read as empty. */
  async maskedMany(companyId: string, employeeIds: string[]): Promise<Map<string, EmployeeSensitive>> {
    const rows = await this.prisma.hrEmployeeSensitive.findMany({ where: { companyId, employeeId: { in: employeeIds } } });
    const out = new Map<string, EmployeeSensitive>();
    for (const r of rows) {
      const nik = this.crypto.open(r.nikEnc);
      const account = this.crypto.open(r.bankAccountEnc);
      const address = this.crypto.open(r.addressEnc);
      out.set(r.employeeId, {
        nik: nik ? maskNik(nik) : '',
        npwp: r.npwpEnc ? maskTail(this.crypto.open(r.npwpEnc)) : null,
        bankName: r.bankName,
        bankAccount: account ? maskTail(account) : '',
        address: address ? `${address.split(',').pop()?.trim() ?? ''} (disamarkan)` : '',
        ptkp: r.ptkp as PtkpCode,
      });
    }
    return out;
  }

  /** The employee's own address, for their own screen (not a reveal of someone else's data). */
  async ownAddress(companyId: string, employeeId: string): Promise<string | null> {
    const r = await this.prisma.hrEmployeeSensitive.findFirst({ where: { companyId, employeeId }, select: { addressEnc: true } });
    return r ? this.crypto.open(r.addressEnc) : null;
  }

  async masked(companyId: string, employeeId: string): Promise<{ nik: string; npwp: string | null; bankName: string; bankAccount: string; address: string; ptkp: string } | null> {
    const r = await this.prisma.hrEmployeeSensitive.findFirst({ where: { companyId, employeeId } });
    if (!r) return null;
    const address = this.crypto.open(r.addressEnc);
    return {
      nik: maskNik(this.crypto.open(r.nikEnc)),
      npwp: r.npwpEnc ? maskTail(this.crypto.open(r.npwpEnc)) : null,
      bankName: r.bankName,
      bankAccount: maskTail(this.crypto.open(r.bankAccountEnc)),
      address: `${address.split(',').pop()?.trim() ?? ''} (disamarkan)`,
      ptkp: r.ptkp,
    };
  }

  async reveal(actor: Actor, employeeId: string, input: RevealInput): Promise<RevealDto> {
    const body = revealSchema.parse(input);
    const field = body.field as SensitiveField;
    const kind: SensitiveKind = SENSITIVE_FIELDS[field];
    const role = hrRoleFromCodes(actor.roles);
    const emp = await this.prisma.hrEmployee.findFirst({ where: { id: employeeId, companyId: actor.companyId }, select: { id: true, userId: true } });
    if (!emp) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
    const own = emp.userId === actor.userId;
    const access = own ? 'OPEN' : actor.permissions.has(P.hr.sensitive) ? sensitiveAccess(role, kind) : 'MASKED';
    if (access === 'MASKED') throw new DomainError('HR_SENSITIVE_FORBIDDEN', `Peran ${HR_ROLES[role]} tidak bisa membuka ${field === 'REKENING' ? 'rekening' : field === 'ALAMAT' ? 'alamat' : field} karyawan.`);
    const reason = body.reason?.trim() || null;
    if (access === 'REASON' && (!reason || reason.length < 5)) throw new DomainError('HR_REASON_REQUIRED', 'Tulis alasan membuka data ini (minimal 5 huruf) — tercatat di log akses.');
    return this.prisma.tx(async (tx) => {
      const r = await tx.hrEmployeeSensitive.findUnique({ where: { employeeId } });
      if (!r) throw new DomainError('HR_SENSITIVE_NOT_FOUND', 'Data sensitif karyawan ini belum diisi.');
      const sealed = field === 'NIK' ? r.nikEnc : field === 'NPWP' ? r.npwpEnc : field === 'ALAMAT' ? r.addressEnc : r.bankAccountEnc;
      if (!sealed) throw new DomainError('HR_SENSITIVE_NOT_FOUND', 'Data ini belum diisi.');
      await tx.hrSensitiveAccessLog.create({
        data: { id: uuidv7(), companyId: actor.companyId, actorId: actor.userId, actorRole: own ? 'KARYAWAN' : role, employeeId, field, kind, reason, ip: actor.ip },
      });
      return { field, value: this.crypto.open(sealed) };
    });
  }

  /** The access log, newest first, with a simple "needs a look" flag (ADR-040 §6). */
  async accessLog(actor: Actor, q: { days: number }): Promise<AccessLogDto[]> {
    const since = new Date(Date.now() - q.days * 86_400_000);
    const rows = await this.prisma.hrSensitiveAccessLog.findMany({ where: { companyId: actor.companyId, at: { gte: since } }, orderBy: { at: 'desc' }, take: 500 });
    const userIds = [...new Set(rows.map((r) => r.actorId))];
    const empIds = [...new Set(rows.map((r) => r.employeeId))];
    const [users, emps] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
      this.prisma.hrEmployee.findMany({ where: { id: { in: empIds } }, select: { id: true, name: true } }),
    ]);
    const wib = (d: Date) => new Date(d.getTime() + 7 * 3_600_000);
    const perDay = new Map<string, number>();
    for (const r of rows) {
      const k = `${r.actorId}|${wib(r.at).toISOString().slice(0, 10)}`;
      perDay.set(k, (perDay.get(k) ?? 0) + 1);
    }
    return rows.map((r) => {
      const h = wib(r.at).getUTCHours();
      const many = (perDay.get(`${r.actorId}|${wib(r.at).toISOString().slice(0, 10)}`) ?? 0) > 20;
      return {
        id: r.id,
        at: r.at.toISOString(),
        actorName: users.find((u) => u.id === r.actorId)?.fullName ?? '—',
        actorRole: r.actorRole as HrRole,
        kind: r.kind as SensitiveKind,
        subject: `${emps.find((e) => e.id === r.employeeId)?.name ?? '—'} · ${r.field}`,
        reason: r.reason,
        from: r.ip ?? 'web',
        unusual: h < 6 || h >= 21 ? 'Di luar jam kerja' : many ? 'Lebih dari 20 kali dalam sehari' : null,
      };
    });
  }
}
