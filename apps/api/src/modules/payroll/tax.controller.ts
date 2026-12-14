import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { clock } from '@vantor/domain-kit';
import {
  COST_COMPONENT_LABEL,
  COST_COMPONENTS,
  P,
  PAY_REPORT_GROUPS,
  priorIncomeSchema,
  slipOpenSchema,
  taxSettingsSchema,
  type A1DetailDto,
  type A1ListDto,
  type BpjsReportDto,
  type CompareReportDto,
  type CostReportDto,
  type LaborCostCardDto,
  type Pph21MonthDto,
  type PriorIncomeDto,
  type PriorIncomeInput,
  type SlipOpenInput,
  type TaxIssuesDto,
  type TaxSettingsDto,
  type TaxSettingsInput,
  type TrendReportDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { PayrollTaxService } from './tax.service.js';
import { PayrollReportsService } from './reports.service.js';
import { PayrollSlipsService } from './slips.service.js';
import { a1Pdf, a1Zip, bpa1Xlsx, bpmpXlsx, recapXlsx, type DownloadFile } from './tax-files.js';

const uuid = { schema: z.uuid() };
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Format bulan YYYY-MM.');
const yearQ = z.object({ year: z.coerce.number().int().min(2020).max(2100) });
const monthQ = z.object({ month, branchId: z.uuid().optional() });
const issuesQ = z.object({
  year: z.coerce.number().int().min(2020).max(2100),
  month: month.optional(),
  branchId: z.uuid().optional(),
});
const rangeQ = z.object({
  from: month,
  to: month,
  group: z.enum(PAY_REPORT_GROUPS).default('branch'),
});
const compareQ = z.object({
  month,
  against: z.enum(['prev', 'yoy']).default('prev'),
  group: z.enum(PAY_REPORT_GROUPS).default('branch'),
});
const trendQ = z.object({ to: month });
const priorQ = z.object({
  employeeId: z.uuid(),
  year: z.coerce.number().int().min(2020).max(2100),
});

function send(res: Response, f: DownloadFile): void {
  res.setHeader('Content-Type', f.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(f.body);
}

/** v0.12.4 Penggajian › Laporan & pajak (R1–R8). */
@Controller('payroll')
export class PayrollTaxController {
  constructor(
    private readonly tax: PayrollTaxService,
    private readonly reports: PayrollReportsService,
  ) {}

  // ── R1 pemotong ──
  @Get('tax/settings')
  @RequirePermission(P.payroll.view)
  settings(@CurrentActor() a: Actor): Promise<TaxSettingsDto> {
    return this.tax.getSettings(a);
  }

  @Put('tax/settings')
  @RequirePermission(P.payroll.settings)
  saveSettings(
    @CurrentActor() a: Actor,
    @Body({ schema: taxSettingsSchema }) body: TaxSettingsInput,
  ): Promise<TaxSettingsDto> {
    return this.tax.putSettings(a, body);
  }

  // ── R6 pemberi kerja sebelumnya ──
  @Get('tax/prior')
  @RequirePermission(P.payroll.view)
  prior(
    @CurrentActor() a: Actor,
    @Query({ schema: priorQ }) q: z.infer<typeof priorQ>,
  ): Promise<PriorIncomeDto[]> {
    return this.tax.priorList(a, q.employeeId, q.year);
  }

  @Post('tax/prior')
  @RequirePermission(P.payroll.prepare)
  addPrior(
    @CurrentActor() a: Actor,
    @Body({ schema: priorIncomeSchema }) body: PriorIncomeInput,
  ): Promise<PriorIncomeDto[]> {
    return this.tax.priorAdd(a, body);
  }

  @Delete('tax/prior/:id')
  @HttpCode(204)
  @RequirePermission(P.payroll.prepare)
  deletePrior(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<void> {
    return this.tax.priorDelete(a, id);
  }

  // ── R2 kelengkapan ──
  @Get('tax/issues')
  @RequirePermission(P.payroll.view)
  issues(
    @CurrentActor() a: Actor,
    @Query({ schema: issuesQ }) q: z.infer<typeof issuesQ>,
  ): Promise<TaxIssuesDto> {
    return this.tax.issues(a, q.year, q.month, q.branchId);
  }

  // ── R3 PPh 21 masa ──
  @Get('tax/pph21')
  @RequirePermission(P.payroll.view)
  pph21(
    @CurrentActor() a: Actor,
    @Query({ schema: monthQ }) q: z.infer<typeof monthQ>,
  ): Promise<Pph21MonthDto> {
    return this.tax.pph21Month(a, q.month, q.branchId);
  }

  @Get('tax/pph21/bpmp.xlsx')
  @RequirePermission(P.payroll.amounts)
  async bpmp(
    @CurrentActor() a: Actor,
    @Query({ schema: monthQ }) q: z.infer<typeof monthQ>,
    @Res() res: Response,
  ): Promise<void> {
    const r = await this.tax.bpmpRows(a, q.month, q.branchId);
    send(res, await bpmpXlsx(q.month, r.npwp, r.rows, clock.now().toISOString().slice(0, 10)));
  }

  @Get('tax/pph21/rekap.xlsx')
  @RequirePermission(P.payroll.amounts)
  async pph21Recap(
    @CurrentActor() a: Actor,
    @Query({ schema: monthQ }) q: z.infer<typeof monthQ>,
    @Res() res: Response,
  ): Promise<void> {
    const m = await this.tax.pph21Month(a, q.month, q.branchId);
    send(
      res,
      await recapXlsx(
        `pph21-${q.month}.xlsx`,
        `PPh 21 masa ${q.month}`,
        [
          'NIK karyawan',
          'Nama',
          'Cabang',
          'PTKP',
          'Metode',
          'Penghasilan bruto',
          'Tarif',
          'PPh 21',
        ],
        m.rows.map((r) => [
          r.code,
          r.name,
          r.branchCode,
          r.ptkp,
          r.method === 'GROSS_UP' ? 'Gross-up' : 'Gross',
          Number(r.gross),
          r.rate,
          Number(r.pph21),
        ]),
      ),
    );
  }

  // ── R4 1721-A1 ──
  @Get('tax/a1')
  @RequirePermission(P.payroll.view)
  a1List(
    @CurrentActor() a: Actor,
    @Query({ schema: yearQ }) q: z.infer<typeof yearQ>,
  ): Promise<A1ListDto> {
    return this.tax.a1List(a, q.year);
  }

  @Post('tax/a1/issue')
  @HttpCode(200)
  @RequirePermission(P.payroll.prepare)
  issue(
    @CurrentActor() a: Actor,
    @Body({ schema: yearQ }) body: z.infer<typeof yearQ>,
  ): Promise<{ issued: number; revised: number; skipped: number }> {
    return this.tax.issueAll(a, body.year);
  }

  @Get('tax/a1/bpa1.xlsx')
  @RequirePermission(P.payroll.amounts)
  async bpa1(
    @CurrentActor() a: Actor,
    @Query({ schema: yearQ }) q: z.infer<typeof yearQ>,
    @Res() res: Response,
  ): Promise<void> {
    const slips = await this.tax.a1All(a, q.year);
    send(res, await bpa1Xlsx(q.year, slips[0]!.withholder.npwp, slips));
  }

  @Get('tax/a1/all.zip')
  @RequirePermission(P.payroll.amounts)
  async zip(
    @CurrentActor() a: Actor,
    @Query({ schema: yearQ }) q: z.infer<typeof yearQ>,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await a1Zip(q.year, await this.tax.a1All(a, q.year)));
  }

  @Get('tax/a1/:id')
  @RequirePermission(P.payroll.amounts)
  a1(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<A1DetailDto> {
    return this.tax.a1Detail(a, id);
  }

  @Get('tax/a1/:id/pdf')
  @RequirePermission(P.payroll.amounts)
  async a1PdfOne(
    @CurrentActor() a: Actor,
    @Param('id', uuid) id: string,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await a1Pdf(await this.tax.a1Detail(a, id)));
  }

  // ── R7 laporan ──
  @Get('reports/cost')
  @RequirePermission(P.payroll.view)
  cost(
    @CurrentActor() a: Actor,
    @Query({ schema: rangeQ }) q: z.infer<typeof rangeQ>,
  ): Promise<CostReportDto> {
    return this.reports.cost(a, q.from, q.to, q.group);
  }

  @Get('reports/cost.xlsx')
  @RequirePermission(P.payroll.amounts)
  async costXlsx(
    @CurrentActor() a: Actor,
    @Query({ schema: rangeQ }) q: z.infer<typeof rangeQ>,
    @Res() res: Response,
  ): Promise<void> {
    const r = await this.reports.cost(a, q.from, q.to, q.group);
    const row = (x: CostReportDto['total']) => [
      x.label,
      x.people,
      ...COST_COMPONENTS.map((c) => Number(x.amounts?.[c] ?? 0)),
      Number(x.average ?? 0),
    ];
    send(
      res,
      await recapXlsx(
        `biaya-gaji-${q.from}_${q.to}.xlsx`,
        `Biaya gaji ${q.from} s.d. ${q.to} per ${q.group}`,
        [
          'Kelompok',
          'Orang',
          ...COST_COMPONENTS.map((c) => COST_COMPONENT_LABEL[c]),
          'Rata-rata per orang',
        ],
        [...r.rows.map(row), row(r.total)],
      ),
    );
  }

  @Get('reports/bpjs')
  @RequirePermission(P.payroll.view)
  bpjs(
    @CurrentActor() a: Actor,
    @Query({ schema: rangeQ }) q: z.infer<typeof rangeQ>,
  ): Promise<BpjsReportDto> {
    return this.reports.bpjs(a, q.from, q.to);
  }

  @Get('reports/compare')
  @RequirePermission(P.payroll.view)
  compare(
    @CurrentActor() a: Actor,
    @Query({ schema: compareQ }) q: z.infer<typeof compareQ>,
  ): Promise<CompareReportDto> {
    return this.reports.compare(a, q.month, q.against, q.group);
  }

  @Get('reports/trend')
  @RequirePermission(P.payroll.view)
  trend(
    @CurrentActor() a: Actor,
    @Query({ schema: trendQ }) q: z.infer<typeof trendQ>,
  ): Promise<TrendReportDto> {
    return this.reports.trend(a, q.to);
  }

  @Get('reports/card')
  @RequirePermission(P.payroll.view)
  card(@CurrentActor() a: Actor): Promise<LaborCostCardDto> {
    return this.reports.card(a, clock.now().toISOString().slice(0, 10));
  }
}

/** Absensi › Slip gaji › 1721-A1: the employee's own tax slip, opened with the slip PIN (Q10). */
@Controller('absensi/slips/tax')
export class AbsensiTaxSlipsController {
  constructor(private readonly slips: PayrollSlipsService) {}

  @Post(':id/open')
  @HttpCode(200)
  @RequirePermission(P.attendance.self)
  open(
    @CurrentActor() a: Actor,
    @Param('id', uuid) id: string,
    @Body({ schema: slipOpenSchema }) body: SlipOpenInput,
  ): Promise<A1DetailDto> {
    return this.slips.openTax(a, id, body.pin);
  }

  @Post(':id/pdf')
  @HttpCode(200)
  @RequirePermission(P.attendance.self)
  async pdf(
    @CurrentActor() a: Actor,
    @Param('id', uuid) id: string,
    @Body({ schema: slipOpenSchema }) body: SlipOpenInput,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await a1Pdf(await this.slips.openTax(a, id, body.pin)));
  }
}
