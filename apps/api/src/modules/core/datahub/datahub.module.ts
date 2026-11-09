import { Body, Controller, Get, HttpCode, Module, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { DomainError } from '@vantor/domain-kit';
import { dataHubEntitySchema, exportQuerySchema, IMPORT_LIMITS, P, type DataHubEntity, type ExportQuery } from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { DataHubService } from './application/datahub.service.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const entityParam = { schema: dataHubEntitySchema };

/** The parts of a multer memory upload we use. */
type UploadedSpreadsheet = { originalname: string; buffer: Buffer; size: number };

function sendFile(res: Response, buffer: Buffer, fileName: string, type: string) {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
}

@Controller('data-hub')
class DataHubController {
  constructor(private readonly hub: DataHubService) {}

  @Get('entities')
  @RequirePermission(P.datahub.import)
  entities() {
    return this.hub.entities();
  }

  @Get('templates/:entity')
  @RequirePermission(P.datahub.import)
  async template(@Param('entity', entityParam) entity: DataHubEntity, @Res() res: Response) {
    sendFile(res, await this.hub.template(entity), `template-${entity}.xlsx`, XLSX);
  }

  @Get('exports/:entity')
  @RequirePermission(P.datahub.export)
  async export(@CurrentActor() a: Actor, @Param('entity', entityParam) entity: DataHubEntity, @Query({ schema: exportQuerySchema }) q: ExportQuery, @Res() res: Response) {
    const date = new Date().toISOString().slice(0, 10);
    const buf = await this.hub.export(a, entity, q.format);
    sendFile(res, buf, `${entity}-${date}.${q.format}`, q.format === 'csv' ? 'text/csv; charset=utf-8' : XLSX);
  }

  /** multipart/form-data: `entity` field + `file` (.xlsx or .csv, ≤ 5 MB). Kept in memory, never on disk. */
  @Post('imports')
  @RequirePermission(P.datahub.import)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMPORT_LIMITS.maxBytes, files: 1 } }))
  preview(@CurrentActor() a: Actor, @Body({ schema: z.object({ entity: dataHubEntitySchema }) }) body: { entity: DataHubEntity }, @UploadedFile() file?: UploadedSpreadsheet) {
    if (!file) throw new DomainError('CORE_IMPORT_BAD_FILE', 'Pilih file .xlsx atau .csv.');
    return this.hub.preview(a, body.entity, file);
  }

  @Get('imports')
  @RequirePermission(P.datahub.import)
  history(@CurrentActor() a: Actor) {
    return this.hub.history(a);
  }

  @Get('imports/:id')
  @RequirePermission(P.datahub.import)
  get(@CurrentActor() a: Actor, @Param('id', { schema: z.uuid() }) id: string) {
    return this.hub.get(a, id);
  }

  @Post('imports/:id/commit')
  @HttpCode(200)
  @RequirePermission(P.datahub.import)
  commit(@CurrentActor() a: Actor, @Param('id', { schema: z.uuid() }) id: string) {
    return this.hub.commit(a, id);
  }
}

@Module({ controllers: [DataHubController], providers: [DataHubService] })
export class DataHubModule {}
