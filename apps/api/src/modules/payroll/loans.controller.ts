import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import {
  BANK_FORMATS,
  LOAN_STATUSES,
  loanDeferSchema,
  loanDisburseMarkSchema,
  loanDisburseSchema,
  loanPrepaySchema,
  loanRequestSchema,
  P,
  type LoanDeferInput,
  type LoanDisburseInput,
  type LoanDisburseMarkInput,
  type LoanDto,
  type LoanPrepayInput,
  type LoanRequestInput,
  type MyLoansDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { PayrollLoansService } from './loans.service.js';

const uuid = { schema: z.uuid() };
const listQuerySchema = z.object({ status: z.enum(LOAN_STATUSES).optional() });
const fileQuerySchema = z.object({ format: z.enum(BANK_FORMATS) });

/** Absensi › Kasbon & pinjaman: the signed-in employee's own requests (v0.12.2). */
@Controller('absensi/loans')
export class AbsensiLoansController {
  constructor(private readonly loans: PayrollLoansService) {}

  @Get()
  @RequirePermission(P.attendance.self)
  mine(@CurrentActor() a: Actor): Promise<MyLoansDto> {
    return this.loans.mine(a);
  }

  @Post()
  @RequirePermission(P.attendance.self)
  request(@CurrentActor() a: Actor, @Body({ schema: loanRequestSchema }) body: LoanRequestInput): Promise<LoanDto> {
    return this.loans.request(a, body);
  }

  @Post(':id/defer')
  @HttpCode(204)
  @RequirePermission(P.attendance.self)
  defer(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: loanDeferSchema }) body: LoanDeferInput): Promise<void> {
    return this.loans.requestDefer(a, id, body);
  }
}

/** Penggajian › Kasbon & pinjaman: HR & Finance (list, disburse, bank file, repay). */
@Controller('payroll/loans')
export class PayrollLoansController {
  constructor(private readonly loans: PayrollLoansService) {}

  @Get()
  @RequirePermission(P.payroll.view)
  list(@CurrentActor() a: Actor, @Query({ schema: listQuerySchema }) q: z.infer<typeof listQuerySchema>): Promise<LoanDto[]> {
    return this.loans.list(a, q.status);
  }

  @Get('leavers')
  @RequirePermission(P.payroll.view)
  leavers(@CurrentActor() a: Actor): Promise<LoanDto[]> {
    return this.loans.leaversOpen(a);
  }

  @Post('disbursements')
  @RequirePermission(P.payroll.pay)
  async disburse(@CurrentActor() a: Actor, @Body({ schema: loanDisburseSchema }) body: LoanDisburseInput): Promise<{ id: string }> {
    return { id: await this.loans.disburse(a, body) };
  }

  @Post('disbursements/:id/mark')
  @HttpCode(204)
  @RequirePermission(P.payroll.pay)
  mark(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: loanDisburseMarkSchema }) body: LoanDisburseMarkInput): Promise<void> {
    return this.loans.markDisbursed(a, id, body);
  }

  @Get('disbursements/:id/file')
  @RequirePermission(P.payroll.pay)
  async file(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Query({ schema: fileQuerySchema }) q: z.infer<typeof fileQuerySchema>, @Res() res: Response): Promise<void> {
    const f = await this.loans.disbursementFile(a, id, q.format);
    res.setHeader('Content-Type', `${f.mime}; charset=utf-8`);
    res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(f.content);
  }

  @Post(':id/prepay')
  @HttpCode(204)
  @RequirePermission(P.payroll.pay)
  prepay(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: loanPrepaySchema }) body: LoanPrepayInput): Promise<void> {
    return this.loans.prepay(a, id, body);
  }
}
