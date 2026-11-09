import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  DATAHUB_ENTITIES,
  IMPORT_LIMITS,
  type DataHubEntity,
  type DataHubEntityDto,
  type ImportJobDto,
  type ImportPreviewDto,
  type ImportSummaryDto,
} from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { DataHubRegistry, type DataImporter, type PlannedRow, type RawRow } from '../../../../platform/datahub/importer.js';
import { readCsv, readXlsx, writeCsv, writeXlsx } from './spreadsheet.js';

const PREVIEW_TTL_MS = 24 * 3_600_000;
const PREVIEW_ROWS = 500;
/** Bulk imports may take longer than a normal write (5 000 rows × several tables). */
const BULK_TX = { timeoutMs: 120_000 };

function summarize(plan: PlannedRow[], notes?: string[]): ImportSummaryDto {
  const count = (a: PlannedRow['action']) => plan.filter((p) => p.action === a).length;
  return { total: plan.length, create: count('CREATE'), update: count('UPDATE'), unchanged: count('UNCHANGED'), error: count('ERROR'), ...(notes?.length ? { notes } : {}) };
}

/** Orchestrates file → job → preview → commit (ADR-011). Knows importers only through the registry. */
@Injectable()
export class DataHubService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: DataHubRegistry,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  private importer(entity: DataHubEntity): DataImporter {
    const i = this.registry.get(entity);
    if (!i) throw new DomainError('CORE_IMPORT_ENTITY_NOT_FOUND', `Jenis data ${entity} belum didukung.`);
    return i;
  }

  entities(): DataHubEntityDto[] {
    return (Object.keys(DATAHUB_ENTITIES) as DataHubEntity[])
      .map((k) => this.registry.get(k))
      .filter((i): i is DataImporter => !!i)
      .map((i) => ({ key: i.entity, label: i.label, columns: i.columns }));
  }

  template(entity: DataHubEntity): Promise<Buffer> {
    const i = this.importer(entity);
    return writeXlsx(i.label, i.columns, []);
  }

  async export(actor: Actor, entity: DataHubEntity, format: 'xlsx' | 'csv'): Promise<Buffer> {
    const i = this.importer(entity);
    const rows = await i.exportRows(actor);
    return format === 'csv' ? writeCsv(i.columns, rows) : writeXlsx(i.label, i.columns, rows);
  }

  /** Step 1: parse + plan (no data changes). The job keeps the normalized rows for step 2. */
  async preview(actor: Actor, entity: DataHubEntity, file: { originalname: string; buffer: Buffer; size: number }): Promise<ImportPreviewDto> {
    const i = this.importer(entity);
    if (file.size > IMPORT_LIMITS.maxBytes) throw new DomainError('CORE_IMPORT_TOO_LARGE', 'File maksimal 5 MB.');
    const name = file.originalname.toLowerCase();
    let rows: RawRow[];
    if (name.endsWith('.xlsx')) rows = await readXlsx(file.buffer, i.columns, IMPORT_LIMITS.maxRows);
    else if (name.endsWith('.csv')) rows = readCsv(file.buffer, i.columns, IMPORT_LIMITS.maxRows);
    else throw new DomainError('CORE_IMPORT_BAD_FILE', 'Format file harus .xlsx atau .csv.');

    const plan = await this.prisma.tx((tx) => i.plan(tx, actor, rows), BULK_TX);
    const summary = summarize(plan);
    const id = uuidv7();
    await this.prisma.importJob.create({
      data: {
        id,
        companyId: actor.companyId,
        entity,
        fileName: file.originalname.slice(0, 200),
        status: 'PREVIEWED',
        summary: summary as unknown as Prisma.InputJsonValue,
        rows: rows as unknown as Prisma.InputJsonValue,
        plan: plan as unknown as Prisma.InputJsonValue,
        errorCount: summary.error,
        createdBy: actor.userId,
      },
    });
    return this.toPreview(id, entity, file.originalname, 'PREVIEWED', summary, plan);
  }

  async get(actor: Actor, id: string): Promise<ImportPreviewDto> {
    const job = await this.prisma.importJob.findFirst({ where: { id, companyId: actor.companyId } });
    if (!job) throw new DomainError('CORE_IMPORT_NOT_FOUND', 'Impor tidak ditemukan.');
    return this.toPreview(job.id, job.entity as DataHubEntity, job.fileName, job.status as ImportPreviewDto['status'], job.summary as unknown as ImportSummaryDto, job.plan as unknown as PlannedRow[]);
  }

  /** Step 2: all-or-nothing (CORE-R22). Re-plans inside the transaction and refuses any drift. */
  commit(actor: Actor, id: string): Promise<ImportPreviewDto> {
    return this.prisma.tx(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM core.import_jobs WHERE id = ${id}::uuid AND company_id = ${actor.companyId}::uuid FOR UPDATE`;
      if (!locked.length) throw new DomainError('CORE_IMPORT_NOT_FOUND', 'Impor tidak ditemukan.');
      const job = await tx.importJob.findUniqueOrThrow({ where: { id } });
      if (job.status !== 'PREVIEWED') throw new DomainError('CORE_IMPORT_ALREADY_DONE_CONFLICT', 'Impor ini sudah diproses.');
      if (Date.now() - job.createdAt.getTime() > PREVIEW_TTL_MS) {
        throw new DomainError('CORE_IMPORT_STALE_CONFLICT', 'Pratinjau sudah lebih dari 24 jam. Unggah ulang file.');
      }
      if (job.errorCount > 0) throw new DomainError('CORE_IMPORT_HAS_ERRORS', 'Masih ada baris error. Perbaiki file lalu unggah ulang.');

      const i = this.importer(job.entity as DataHubEntity);
      const rows = job.rows as unknown as RawRow[];
      const previewPlan = job.plan as unknown as PlannedRow[];
      const fresh = await i.plan(tx, actor, rows);
      const drift = fresh.find((p, k) => p.action !== previewPlan[k]?.action);
      if (drift) {
        throw new DomainError(
          'CORE_IMPORT_STALE_CONFLICT',
          `Data berubah sejak pratinjau (baris ${drift.rowNo}: ${drift.action}${drift.errors.length ? ` — ${drift.errors[0]}` : ''}). Unggah ulang file.`,
        );
      }
      const { notes } = await i.apply(tx, actor, rows, fresh);
      const summary = summarize(fresh, notes);
      await tx.importJob.update({
        where: { id },
        data: { status: 'COMMITTED', committedAt: new Date(), summary: summary as unknown as Prisma.InputJsonValue },
      });
      await this.outbox.add(
        tx,
        makeEvent(actor, {
          type: 'core.DataImported',
          aggregate: { type: 'ImportJob', id },
          summary: { entity: job.entity, create: summary.create, update: summary.update },
          payload: { entity: job.entity, fileName: job.fileName, ...summary },
        }),
      );
      await this.audit.record(tx, actor, { action: 'IMPORT', entity: `datahub.${job.entity}`, entityId: id, after: { fileName: job.fileName, ...summary } });
      return this.toPreview(id, job.entity as DataHubEntity, job.fileName, 'COMMITTED', summary, fresh);
    }, BULK_TX);
  }

  async history(actor: Actor): Promise<ImportJobDto[]> {
    const jobs = await this.prisma.importJob.findMany({
      where: { companyId: actor.companyId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, entity: true, fileName: true, status: true, summary: true, createdBy: true, createdAt: true, committedAt: true },
    });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(jobs.map((j) => j.createdBy))] } }, select: { id: true, fullName: true } });
    const names = new Map(users.map((u) => [u.id, u.fullName]));
    return jobs.map((j) => ({
      id: j.id,
      entity: j.entity as DataHubEntity,
      fileName: j.fileName,
      status: j.status as ImportJobDto['status'],
      summary: j.summary as unknown as ImportSummaryDto,
      createdBy: names.get(j.createdBy) ?? '—',
      createdAt: j.createdAt.toISOString(),
      committedAt: j.committedAt?.toISOString() ?? null,
    }));
  }

  private toPreview(id: string, entity: DataHubEntity, fileName: string, status: ImportPreviewDto['status'], summary: ImportSummaryDto, plan: PlannedRow[]): ImportPreviewDto {
    const errors = plan.filter((p) => p.action === 'ERROR');
    const others = plan.filter((p) => p.action !== 'ERROR').slice(0, PREVIEW_ROWS);
    return {
      jobId: id,
      entity,
      fileName,
      status,
      summary,
      rows: [...errors, ...others].sort((a, b) => a.rowNo - b.rowNo),
      canCommit: status === 'PREVIEWED' && summary.error === 0 && summary.create + summary.update > 0,
    };
  }
}
