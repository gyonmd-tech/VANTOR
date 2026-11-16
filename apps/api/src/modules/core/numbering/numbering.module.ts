import { Body, Controller, Get, Global, Injectable, Module, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import { DomainError, clock } from '@vantor/domain-kit';
import {
  P,
  updateDocumentFormatSchema,
  type DocumentFormatDto,
  type UpdateDocumentFormatDto,
} from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';
import { NumberingFacade } from './public/numbering.facade.js';
import { NO_BRANCH, formatDocumentNumber, periodKey, type ResetPeriod } from './domain/document-number.js';

export const NUMBERING_PERMISSIONS: PermissionDef[] = [
  { key: P.numbering.manage, description: 'Mengatur format penomoran dokumen' },
];

@Injectable()
class NumberingAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor): Promise<DocumentFormatDto[]> {
    const [formats, branch] = await Promise.all([
      this.prisma.documentFormat.findMany({ where: { companyId: actor.companyId }, orderBy: { docType: 'asc' } }),
      this.prisma.branch.findFirst({ where: { companyId: actor.companyId, isActive: true }, orderBy: { code: 'asc' } }),
    ]);
    const now = clock.now();
    // Preview = what the next number would be for the first branch, without consuming it.
    const seqs = await this.prisma.documentSequence.findMany({
      where: { companyId: actor.companyId, branchId: branch?.id ?? NO_BRANCH },
    });
    return formats.map((f) => {
      const key = periodKey(f.resetPeriod as ResetPeriod, now);
      const last = seqs.find((s) => s.docType === f.docType && s.periodKey === key)?.lastNo ?? 0;
      return {
        docType: f.docType,
        name: f.name,
        pattern: f.pattern,
        resetPeriod: f.resetPeriod as DocumentFormatDto['resetPeriod'],
        preview: formatDocumentNumber(f.pattern, { type: f.docType, branchCode: branch?.code ?? null, date: now, seq: last + 1 }),
      };
    });
  }

  update(actor: Actor, docType: string, dto: UpdateDocumentFormatDto) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.documentFormat.findUnique({ where: { companyId_docType: { companyId: actor.companyId, docType } } });
      if (!before) throw new DomainError('CORE_DOCUMENT_FORMAT_NOT_FOUND', 'Jenis dokumen tidak ditemukan.');
      const after = await tx.documentFormat.update({
        where: { companyId_docType: { companyId: actor.companyId, docType } },
        data: { ...dto, updatedAt: new Date() },
      });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'core.document_format', entityId: docType, before, after });
      return after;
    });
  }
}

@Controller('document-formats')
class NumberingController {
  constructor(private readonly svc: NumberingAdminService) {}

  @Get()
  @RequirePermission(P.numbering.manage)
  list(@CurrentActor() a: Actor) {
    return this.svc.list(a);
  }

  @Put(':docType')
  @RequirePermission(P.numbering.manage)
  update(
    @CurrentActor() a: Actor,
    @Param('docType', { schema: z.string().regex(/^[A-Z]{2,16}$/) }) docType: string,
    @Body({ schema: updateDocumentFormatSchema }) dto: UpdateDocumentFormatDto,
  ) {
    return this.svc.update(a, docType, dto);
  }
}

@Global()
@Module({
  controllers: [NumberingController],
  providers: [NumberingAdminService, NumberingFacade],
  exports: [NumberingFacade],
})
export class NumberingModule {}
