import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import { DEFAULT_HR_SETTINGS, type BranchAttendanceInput, type HrBranchDto, type HrSettingsDto, type HrSettingsPatch } from '@vantor/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';

/** Pengaturan HRD (P): attendance/overtime/approval rules and each branch's attendance location. */
@Injectable()
export class HrSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(companyId: string): Promise<HrSettingsDto> {
    const r = await this.prisma.hrSettings.findUnique({ where: { companyId } });
    const d = DEFAULT_HR_SETTINGS;
    if (!r) return structuredClone(d);
    return {
      attendance: { ...d.attendance, ...(r.attendance as object) },
      overtime: { ...d.overtime, ...(r.overtime as object) },
      approval: { ...d.approval, ...(r.approval as object) },
    };
  }

  async patch(actor: Actor, p: HrSettingsPatch): Promise<HrSettingsDto> {
    const before = await this.get(actor.companyId);
    const next: HrSettingsDto = {
      attendance: { ...before.attendance, ...p.attendance },
      overtime: { ...before.overtime, ...p.overtime },
      approval: { ...before.approval, ...p.approval },
    };
    if (next.overtime.maxPerWeek < next.overtime.maxPerDay) throw new DomainError('HR_SETTINGS_INVALID', 'Batas lembur tidak masuk akal.');
    await this.prisma.tx(async (tx) => {
      const data = { attendance: next.attendance as unknown as Prisma.InputJsonValue, overtime: next.overtime as unknown as Prisma.InputJsonValue, approval: next.approval as unknown as Prisma.InputJsonValue, updatedAt: new Date(), updatedBy: actor.userId };
      await tx.hrSettings.upsert({ where: { companyId: actor.companyId }, create: { companyId: actor.companyId, ...data }, update: data });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.settings', before, after: next });
    });
    return next;
  }

  async branches(companyId: string): Promise<HrBranchDto[]> {
    const [branches, rows] = await Promise.all([
      this.prisma.branch.findMany({ where: { companyId, isActive: true }, orderBy: { code: 'asc' } }),
      this.prisma.hrBranchAttendance.findMany({ where: { companyId } }),
    ]);
    return branches.map((b) => {
      const r = rows.find((x) => x.branchId === b.id);
      return { id: b.id, code: b.code, name: b.name, lat: r?.lat ?? 0, lng: r?.lng ?? 0, radiusM: r?.radiusM ?? 100, methods: (r?.methods ?? ['HP', 'MESIN']) as HrBranchDto['methods'] };
    });
  }

  async branch(companyId: string, id: string): Promise<HrBranchDto> {
    const b = (await this.branches(companyId)).find((x) => x.id === id);
    if (!b) throw new DomainError('HR_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
    return b;
  }

  async updateBranch(actor: Actor, id: string, p: BranchAttendanceInput): Promise<HrBranchDto> {
    const before = await this.branch(actor.companyId, id);
    const next = { lat: p.lat ?? before.lat, lng: p.lng ?? before.lng, radiusM: p.radiusM ?? before.radiusM, methods: p.methods ?? before.methods };
    await this.prisma.tx(async (tx) => {
      await tx.hrBranchAttendance.upsert({ where: { branchId: id }, create: { branchId: id, companyId: actor.companyId, ...next }, update: { ...next, updatedAt: new Date() } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.branch_attendance', entityId: id, before, after: next });
    });
    return { ...before, ...next };
  }
}
