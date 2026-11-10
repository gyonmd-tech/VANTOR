import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  P,
  accountInputSchema,
  accountingListQuerySchema,
  apListQuerySchema,
  cashAccountInputSchema,
  cashBookQuerySchema,
  cashVoucherInputSchema,
  journalListQuerySchema,
  ledgerQuerySchema,
  manualJournalInputSchema,
  mappingsInputSchema,
  paymentInputSchema,
  periodSchema,
  reopenPeriodSchema,
  reportQuerySchema,
  reverseJournalSchema,
  type AccountingListQuery,
  type ApListQuery,
  type JournalListQuery,
  type ReportQuery,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { CoaService } from '../application/coa.service.js';
import { JournalsService } from '../application/journals.service.js';
import { PeriodsService } from '../application/periods.service.js';
import { PaymentsService } from '../application/payments.service.js';
import { CashService } from '../application/cash.service.js';
import { AccountingReportsService } from '../application/reports.service.js';
import { ReplayService } from '../application/replay.service.js';

const id = { schema: z.uuid('ID tidak valid') };
const list = { schema: accountingListQuerySchema };
type Parsed<T extends z.ZodType> = z.output<T>;

@Controller('accounting')
export class AccountingController {
  constructor(
    private readonly coa: CoaService,
    private readonly journals: JournalsService,
    private readonly periods: PeriodsService,
    private readonly payments: PaymentsService,
    private readonly cash: CashService,
    private readonly reports: AccountingReportsService,
    private readonly replayer: ReplayService,
  ) {}

  // ── COA ──
  @Get('accounts')
  @RequirePermission(P.accReport.view)
  accounts(@CurrentActor() a: Actor) {
    return this.coa.list(a);
  }

  /** Postable accounts for pickers (cash vouchers) — also for finance staff without report access. */
  @Get('accounts/postable')
  @RequirePermission(P.cash.manage)
  postable(@CurrentActor() a: Actor) {
    return this.coa.list(a).then((xs) => xs.filter((x) => x.isPostable && x.isActive));
  }

  @Post('accounts')
  @RequirePermission(P.coa.manage)
  createAccount(@CurrentActor() a: Actor, @Body({ schema: accountInputSchema }) dto: Parsed<typeof accountInputSchema>) {
    return this.coa.create(a, dto);
  }

  @Put('accounts/:id')
  @RequirePermission(P.coa.manage)
  updateAccount(@CurrentActor() a: Actor, @Param('id', id) aid: string, @Body({ schema: accountInputSchema }) dto: Parsed<typeof accountInputSchema>) {
    return this.coa.update(a, aid, dto);
  }

  @Get('mappings')
  @RequirePermission(P.accReport.view)
  mappings(@CurrentActor() a: Actor) {
    return this.coa.mappings(a);
  }

  @Put('mappings')
  @RequirePermission(P.coa.manage)
  setMappings(@CurrentActor() a: Actor, @Body({ schema: mappingsInputSchema }) dto: Parsed<typeof mappingsInputSchema>) {
    return this.coa.setMappings(a, dto.mappings);
  }

  // ── Journals ──
  @Get('journals')
  @RequirePermission(P.accReport.view)
  listJournals(@CurrentActor() a: Actor, @Query({ schema: journalListQuerySchema }) q: JournalListQuery) {
    return this.journals.list(a, q);
  }

  @Get('journals/:id')
  @RequirePermission(P.accReport.view)
  getJournal(@CurrentActor() a: Actor, @Param('id', id) jid: string) {
    return this.journals.get(a, jid);
  }

  @Post('journals/:id/reverse')
  @RequirePermission(P.journal.manage)
  reverse(@CurrentActor() a: Actor, @Param('id', id) jid: string, @Body({ schema: reverseJournalSchema }) dto: Parsed<typeof reverseJournalSchema>) {
    return this.journals.reverse(a, jid, dto);
  }

  @Get('manual-journals')
  @RequirePermission(P.accReport.view)
  manualList(@CurrentActor() a: Actor, @Query(list) q: AccountingListQuery) {
    return this.journals.manualList(a, q);
  }

  @Get('manual-journals/:id')
  @RequirePermission(P.accReport.view)
  manualGet(@CurrentActor() a: Actor, @Param('id', id) mid: string) {
    return this.journals.getManual(a, mid);
  }

  @Post('manual-journals')
  @RequirePermission(P.journal.manage)
  manualCreate(@CurrentActor() a: Actor, @Body({ schema: manualJournalInputSchema }) dto: Parsed<typeof manualJournalInputSchema>) {
    return this.journals.create(a, dto);
  }

  // ── Periods ──
  @Get('periods')
  @RequirePermission(P.accReport.view)
  listPeriods(@CurrentActor() a: Actor) {
    return this.periods.list(a);
  }

  @Get('periods/checklist')
  @RequirePermission(P.accReport.view)
  checklist(@CurrentActor() a: Actor, @Query({ schema: periodSchema }) q: Parsed<typeof periodSchema>) {
    return this.periods.checklist(a, q);
  }

  @Post('periods/close')
  @HttpCode(200)
  @RequirePermission(P.period.manage)
  close(@CurrentActor() a: Actor, @Body({ schema: periodSchema }) dto: Parsed<typeof periodSchema>) {
    return this.periods.close(a, dto);
  }

  @Post('periods/reopen')
  @HttpCode(200)
  @RequirePermission(P.period.manage)
  reopen(@CurrentActor() a: Actor, @Body({ schema: reopenPeriodSchema }) dto: Parsed<typeof reopenPeriodSchema>) {
    return this.periods.reopen(a, dto, dto.reason);
  }

  /** Q1 B: build journals for every stored event (idempotent). */
  @Post('replay')
  @HttpCode(200)
  @RequirePermission(P.period.manage)
  replay(@CurrentActor() a: Actor) {
    return this.replayer.replay(a.companyId);
  }

  // ── AP & payments ──
  @Get('ap')
  @RequirePermission(P.ap.view)
  ap(@CurrentActor() a: Actor, @Query({ schema: apListQuerySchema }) q: ApListQuery) {
    return this.payments.apList(a, q);
  }

  @Get('ap/summary')
  @RequirePermission(P.ap.view)
  apSummary(@CurrentActor() a: Actor) {
    return this.payments.apSummary(a);
  }

  @Get('ap/aging')
  @RequirePermission(P.ap.view)
  apAging(@CurrentActor() a: Actor) {
    return this.payments.apAging(a);
  }

  @Get('payments')
  @RequirePermission(P.ap.view)
  listPayments(@CurrentActor() a: Actor, @Query(list) q: AccountingListQuery) {
    return this.payments.list(a, q);
  }

  @Get('payments/:id')
  @RequirePermission(P.ap.view)
  getPayment(@CurrentActor() a: Actor, @Param('id', id) pid: string) {
    return this.payments.get(a, pid);
  }

  @Post('payments')
  @RequirePermission(P.payment.manage)
  createPayment(@CurrentActor() a: Actor, @Body({ schema: paymentInputSchema }) dto: Parsed<typeof paymentInputSchema>) {
    return this.payments.create(a, dto);
  }

  // ── Cash & bank ──
  @Get('cash-accounts')
  @RequirePermission(P.ap.view)
  cashAccounts(@CurrentActor() a: Actor) {
    return this.cash.accounts(a);
  }

  @Post('cash-accounts')
  @RequirePermission(P.cash.manage)
  createCashAccount(@CurrentActor() a: Actor, @Body({ schema: cashAccountInputSchema }) dto: Parsed<typeof cashAccountInputSchema>) {
    return this.cash.createAccount(a, dto);
  }

  @Put('cash-accounts/:id')
  @RequirePermission(P.cash.manage)
  updateCashAccount(@CurrentActor() a: Actor, @Param('id', id) cid: string, @Body({ schema: cashAccountInputSchema }) dto: Parsed<typeof cashAccountInputSchema>) {
    return this.cash.updateAccount(a, cid, dto);
  }

  @Get('cash-vouchers')
  @RequirePermission(P.ap.view)
  vouchers(@CurrentActor() a: Actor, @Query(list) q: AccountingListQuery) {
    return this.cash.vouchers(a, q);
  }

  @Get('cash-vouchers/:id')
  @RequirePermission(P.ap.view)
  voucher(@CurrentActor() a: Actor, @Param('id', id) vid: string) {
    return this.cash.getVoucher(a, vid);
  }

  @Post('cash-vouchers')
  @RequirePermission(P.cash.manage)
  createVoucher(@CurrentActor() a: Actor, @Body({ schema: cashVoucherInputSchema }) dto: Parsed<typeof cashVoucherInputSchema>) {
    return this.cash.createVoucher(a, dto);
  }

  @Get('cash-book')
  @RequirePermission(P.ap.view)
  cashBook(@CurrentActor() a: Actor, @Query({ schema: cashBookQuerySchema }) q: Parsed<typeof cashBookQuerySchema>) {
    return this.cash.cashBook(a, q);
  }

  // ── Reports ──
  @Get('reports/trial-balance')
  @RequirePermission(P.accReport.view)
  trialBalance(@CurrentActor() a: Actor, @Query({ schema: reportQuerySchema }) q: ReportQuery) {
    return this.reports.trialBalance(a, q);
  }

  @Get('reports/profit-loss')
  @RequirePermission(P.accReport.view)
  profitLoss(@CurrentActor() a: Actor, @Query({ schema: reportQuerySchema }) q: ReportQuery) {
    return this.reports.profitLoss(a, q);
  }

  @Get('reports/balance-sheet')
  @RequirePermission(P.accReport.view)
  balanceSheet(@CurrentActor() a: Actor, @Query({ schema: reportQuerySchema }) q: ReportQuery) {
    return this.reports.balanceSheet(a, q);
  }

  @Get('reports/ledger')
  @RequirePermission(P.accReport.view)
  ledger(@CurrentActor() a: Actor, @Query({ schema: ledgerQuerySchema }) q: Parsed<typeof ledgerQuerySchema>) {
    return this.reports.ledger(a, q);
  }

  @Get('reports/cash-flow')
  @RequirePermission(P.accReport.view)
  cashFlow(@CurrentActor() a: Actor, @Query({ schema: reportQuerySchema }) q: ReportQuery) {
    return this.reports.cashFlow(a, q);
  }

  @Get('summary')
  @RequirePermission(P.ap.view)
  summary(@CurrentActor() a: Actor) {
    return this.reports.summary(a);
  }
}
