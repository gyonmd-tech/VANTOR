import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import {
  adjustmentInputSchema,
  BANK_FORMATS,
  bonusPreviewSchema,
  bonusRuleInputSchema,
  bonusToMonthlySchema,
  gradeInputSchema,
  P,
  payPaymentCreateSchema,
  payPaymentMarkSchema,
  payProfileInputSchema,
  payrollSettingsSchema,
  runCreateSchema,
  type AdjustmentInput,
  type BonusPreviewDto,
  type BonusPreviewInput,
  type BonusRuleDto,
  type BonusRuleInput,
  type BonusToMonthlyInput,
  type ThrProposalDto,
  type GradeDto,
  type GradeInput,
  type PayPaymentCreateInput,
  type PayPaymentDto,
  type PayPaymentMarkInput,
  type PayProfileDto,
  type PayProfileInput,
  type PayrollSettings,
  type RunCreateInput,
  type RunDetailDto,
  type RunDto,
  type TaxTableDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { PayrollSettingsService } from './settings.service.js';
import { PayrollRunsService } from './runs.service.js';
import { PayrollPaymentsService } from './payments.service.js';
import { PayrollIrregularService } from './irregular.service.js';

const uuid = { schema: z.uuid() };
const checkSchema = z.object({ checked: z.boolean() });
const fileQuerySchema = z.object({ format: z.enum(BANK_FORMATS) });

/** Penggajian API (M11, ADR-041). Every route is guarded by a payroll.* permission, so it follows the module switch. */
@Controller('payroll')
export class PayrollController {
  constructor(
    private readonly settings: PayrollSettingsService,
    private readonly runs: PayrollRunsService,
    private readonly payments: PayrollPaymentsService,
    private readonly irregular: PayrollIrregularService,
  ) {}

  // ── Pengaturan ──
  @Get('settings')
  @RequirePermission(P.payroll.view)
  getSettings(@CurrentActor() a: Actor): Promise<PayrollSettings> {
    return this.settings.settings(a.companyId);
  }

  @Put('settings')
  @RequirePermission(P.payroll.settings)
  saveSettings(@CurrentActor() a: Actor, @Body({ schema: payrollSettingsSchema }) body: PayrollSettings): Promise<PayrollSettings> {
    return this.settings.saveSettings(a, body);
  }

  @Get('grades')
  @RequirePermission(P.payroll.view)
  grades(@CurrentActor() a: Actor): Promise<GradeDto[]> {
    return this.settings.grades(a);
  }

  @Post('grades')
  @RequirePermission(P.payroll.settings)
  createGrade(@CurrentActor() a: Actor, @Body({ schema: gradeInputSchema }) body: GradeInput): Promise<GradeDto> {
    return this.settings.saveGrade(a, null, body);
  }

  @Put('grades/:id')
  @RequirePermission(P.payroll.settings)
  updateGrade(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: gradeInputSchema }) body: GradeInput): Promise<GradeDto> {
    return this.settings.saveGrade(a, id, body);
  }

  @Get('tax-tables')
  @RequirePermission(P.payroll.view)
  taxTables(@CurrentActor() a: Actor): Promise<TaxTableDto[]> {
    return this.settings.taxTables(a);
  }

  @Get('profiles')
  @RequirePermission(P.payroll.view)
  profiles(@CurrentActor() a: Actor) {
    return this.settings.profiles(a);
  }

  @Get('profiles/:employeeId')
  @RequirePermission(P.payroll.view)
  profileHistory(@CurrentActor() a: Actor, @Param('employeeId', uuid) employeeId: string): Promise<PayProfileDto[]> {
    return this.settings.profileHistory(a, employeeId);
  }

  @Post('profiles')
  @RequirePermission(P.payroll.settings)
  saveProfile(@CurrentActor() a: Actor, @Body({ schema: payProfileInputSchema }) body: PayProfileInput): Promise<PayProfileDto> {
    return this.settings.saveProfile(a, body);
  }

  // ── THR & bonus (v0.12.3) ──
  @Get('thr/proposals')
  @RequirePermission(P.payroll.view)
  thrProposals(@CurrentActor() a: Actor): Promise<ThrProposalDto[]> {
    return this.irregular.thrProposals(a);
  }

  @Get('bonus-rules')
  @RequirePermission(P.payroll.view)
  bonusRules(@CurrentActor() a: Actor): Promise<BonusRuleDto[]> {
    return this.irregular.rules(a);
  }

  @Post('bonus-rules')
  @RequirePermission(P.payroll.settings)
  createBonusRule(@CurrentActor() a: Actor, @Body({ schema: bonusRuleInputSchema }) body: BonusRuleInput): Promise<BonusRuleDto> {
    return this.irregular.saveRule(a, null, body);
  }

  @Put('bonus-rules/:id')
  @RequirePermission(P.payroll.settings)
  updateBonusRule(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: bonusRuleInputSchema }) body: BonusRuleInput): Promise<BonusRuleDto> {
    return this.irregular.saveRule(a, id, body);
  }

  @Delete('bonus-rules/:id')
  @HttpCode(204)
  @RequirePermission(P.payroll.settings)
  archiveBonusRule(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<void> {
    return this.irregular.archiveRule(a, id);
  }

  @Post('bonus/preview')
  @HttpCode(200)
  @RequirePermission(P.payroll.prepare)
  bonusPreview(@CurrentActor() a: Actor, @Body({ schema: bonusPreviewSchema }) body: BonusPreviewInput): Promise<BonusPreviewDto> {
    return this.irregular.preview(a, body);
  }

  @Post('bonus/to-monthly')
  @RequirePermission(P.payroll.prepare)
  bonusToMonthly(@CurrentActor() a: Actor, @Body({ schema: bonusToMonthlySchema }) body: BonusToMonthlyInput): Promise<RunDetailDto> {
    return this.runs.bonusToMonthly(a, body);
  }

  // ── Siklus ──
  @Get('runs')
  @RequirePermission(P.payroll.view)
  listRuns(@CurrentActor() a: Actor): Promise<RunDto[]> {
    return this.runs.list(a);
  }

  @Post('runs')
  @RequirePermission(P.payroll.prepare)
  createRun(@CurrentActor() a: Actor, @Body({ schema: runCreateSchema }) body: RunCreateInput): Promise<RunDetailDto> {
    return this.runs.create(a, body);
  }

  @Get('runs/:id')
  @RequirePermission(P.payroll.view)
  getRun(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<RunDetailDto> {
    return this.runs.get(a, id);
  }

  @Delete('runs/:id')
  @HttpCode(204)
  @RequirePermission(P.payroll.prepare)
  removeRun(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<void> {
    return this.runs.remove(a, id);
  }

  @Post('runs/:id/recalculate')
  @RequirePermission(P.payroll.prepare)
  recalculate(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<RunDetailDto> {
    return this.runs.recalculate(a, id);
  }

  @Get('runs/:id/adjustments')
  @RequirePermission(P.payroll.view)
  adjustments(@CurrentActor() a: Actor, @Param('id', uuid) id: string) {
    return this.runs.adjustments(a, id);
  }

  @Post('runs/:id/adjustments')
  @RequirePermission(P.payroll.prepare)
  addAdjustment(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: adjustmentInputSchema }) body: AdjustmentInput): Promise<RunDetailDto> {
    return this.runs.addAdjustment(a, id, body);
  }

  @Delete('runs/:id/adjustments/:adjustmentId')
  @RequirePermission(P.payroll.prepare)
  removeAdjustment(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Param('adjustmentId', uuid) adjustmentId: string): Promise<RunDetailDto> {
    return this.runs.removeAdjustment(a, id, adjustmentId);
  }

  @Post('runs/:id/lines/:employeeId/check')
  @HttpCode(204)
  @RequirePermission(P.payroll.prepare)
  check(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Param('employeeId', uuid) employeeId: string, @Body({ schema: checkSchema }) body: { checked: boolean }): Promise<void> {
    return this.runs.check(a, id, employeeId, body.checked);
  }

  @Post('runs/:id/submit')
  @RequirePermission(P.payroll.prepare)
  submit(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<RunDetailDto> {
    return this.runs.submit(a, id);
  }

  @Post('runs/:id/withdraw')
  @RequirePermission(P.payroll.prepare)
  withdraw(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<RunDetailDto> {
    return this.runs.withdraw(a, id);
  }

  @Post('runs/:id/close')
  @RequirePermission(P.payroll.pay)
  close(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<RunDetailDto> {
    return this.runs.close(a, id);
  }

  // ── Pembayaran ──
  @Get('cash-accounts')
  @RequirePermission(P.payroll.pay)
  cashAccounts(@CurrentActor() a: Actor) {
    return this.payments.cashAccounts(a);
  }

  @Get('runs/:id/payments')
  @RequirePermission(P.payroll.view)
  listPayments(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<PayPaymentDto[]> {
    return this.payments.list(a, id);
  }

  @Post('runs/:id/payments')
  @RequirePermission(P.payroll.pay)
  createPayment(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: payPaymentCreateSchema }) body: PayPaymentCreateInput): Promise<PayPaymentDto[]> {
    return this.payments.create(a, id, body);
  }

  @Post('payments/:id/mark')
  @RequirePermission(P.payroll.pay)
  mark(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: payPaymentMarkSchema }) body: PayPaymentMarkInput): Promise<PayPaymentDto[]> {
    return this.payments.mark(a, id, body);
  }

  @Get('payments/:id/file')
  @RequirePermission(P.payroll.pay)
  async file(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Query({ schema: fileQuerySchema }) q: z.infer<typeof fileQuerySchema>, @Res() res: Response): Promise<void> {
    const f = await this.payments.file(a, id, q.format);
    res.setHeader('Content-Type', `${f.mime}; charset=utf-8`);
    res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(f.content);
  }
}
