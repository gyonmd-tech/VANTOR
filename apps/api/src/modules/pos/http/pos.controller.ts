import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Put, Query, Req, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import {
  P,
  cashMoveSchema,
  dayOpenSchema,
  overrideRequestSchema,
  posReportQuerySchema,
  posReturnInputSchema,
  providerInputSchema,
  saleInputSchema,
  saleListQuerySchema,
  salePreviewSchema,
  sessionCloseSchema,
  sessionOpenSchema,
  sessionVerifySchema,
  settlementInputSchema,
  settlementQuerySchema,
  storeDepositSchema,
  controlQuerySchema,
  displayClaimSchema,
  displaySnapshotSchema,
  drawerEventSchema,
  noReceiptQuoteSchema,
  noReceiptReturnSchema,
  voidBatchSchema,
  syncBatchSchema,
  syncIssueQuerySchema,
  syncIssueResolveSchema,
  terminalActivateSchema,
  terminalInputSchema,
  type SaleListQuery,
} from '@vantor/contracts';
import { CurrentActor, Public, RequirePermission, type Actor, type RequestWithActor } from '../../../platform/auth/actor.js';
import { TerminalsService } from '../application/terminals.service.js';
import { SessionsService } from '../application/sessions.service.js';
import { PosSalesService } from '../application/sales.service.js';
import { PosReturnsService } from '../application/returns.service.js';
import { PosMoneyService } from '../application/money.service.js';
import { PosReportsService } from '../application/reports.service.js';
import { PosOfflineService } from '../application/offline.service.js';
import { PosSyncService } from '../application/sync.service.js';
import { PosIssuesService } from '../application/issues.service.js';
import { PosControlsService } from '../application/controls.service.js';
import { PosDisplayService } from '../application/display.service.js';

const id = { schema: z.uuid('ID tidak valid') };
type Out<T extends z.ZodType> = z.output<T>;
/** ADR-025 §3: every register call names its terminal and proves it is the activated device. */
const T = 'x-pos-terminal';
const D = 'x-pos-device';
const page = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(30), branchId: z.uuid().optional(), status: z.string().max(12).optional(), from: z.union([z.iso.date(), z.literal('')]).optional(), to: z.union([z.iso.date(), z.literal('')]).optional(), providerId: z.uuid().optional() });
type Page = z.output<typeof page>;

/** The cashier register (`/pos`): activation, day & session, sales, returns, cash moves (spec m7 P2–P6). */
@Controller('pos')
export class PosController {
  constructor(
    private readonly terminals: TerminalsService,
    private readonly sessions: SessionsService,
    private readonly sales: PosSalesService,
    private readonly returns: PosReturnsService,
    private readonly offline: PosOfflineService,
    private readonly syncer: PosSyncService,
    private readonly controls: PosControlsService,
    private readonly display: PosDisplayService,
  ) {}

  // ── M7c: voids, drawer, returns without a receipt, customer display (ADR-029) ──
  @Post('voids')
  @HttpCode(204)
  @RequirePermission(P.posSale.create)
  voids(@CurrentActor() a: Actor, @Body({ schema: voidBatchSchema }) dto: Out<typeof voidBatchSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.controls.voids(a, t, d, dto.voids);
  }

  @Post('drawer-events')
  @HttpCode(204)
  @RequirePermission(P.posSale.create)
  drawer(@CurrentActor() a: Actor, @Body({ schema: drawerEventSchema }) dto: Out<typeof drawerEventSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.controls.drawer(a, t, d, dto);
  }

  @Get('returns/no-receipt/quote')
  @RequirePermission(P.posSale.create)
  noReceiptQuote(@CurrentActor() a: Actor, @Query({ schema: noReceiptQuoteSchema }) q: Out<typeof noReceiptQuoteSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.returns.noReceiptQuote(a, t, d, q);
  }

  @Post('returns/no-receipt')
  @RequirePermission(P.posSale.create)
  noReceipt(@CurrentActor() a: Actor, @Body({ schema: noReceiptReturnSchema }) dto: Out<typeof noReceiptReturnSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.returns.createNoReceipt(a, t, d, dto);
  }

  @Post('display/pair')
  @HttpCode(200)
  @RequirePermission(P.posSale.create)
  displayPair(@CurrentActor() a: Actor, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.display.pair(a, t, d);
  }

  /** The tablet has no account: the one-time code is the credential (POS-R29). */
  @Post('display/claim')
  @Public()
  @HttpCode(200)
  displayClaim(@Body({ schema: displayClaimSchema }) dto: Out<typeof displayClaimSchema>) {
    return this.display.claim(dto.code);
  }

  @Post('display/snapshot')
  @Public()
  @HttpCode(200)
  displaySnapshot(@Body({ schema: displaySnapshotSchema }) dto: Out<typeof displaySnapshotSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.display.push(t, d, dto);
  }

  @Get('display/current')
  @Public()
  @Header('Cache-Control', 'no-store')
  displayCurrent(@Query({ schema: z.object({ since: z.coerce.number().int().min(0).default(0) }) }) q: { since: number }, @Headers('x-display-token') token?: string) {
    return this.display.current(token, q.since);
  }

  /**
   * M7b (ADR-028): the device token alone authenticates these two — the register may have restarted
   * offline with no cookie session, and offline events carry each person's own signature instead.
   */
  @Get('offline-pack')
  @Public()
  @Header('Cache-Control', 'no-store')
  offlinePack(@Req() req: RequestWithActor, @Query({ schema: z.object({ queued: z.coerce.number().int().min(0).max(100_000).default(0) }) }) q: { queued: number }, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.offline.pack(t, d, q.queued, String(req.id ?? ''));
  }

  @Post('sync')
  @Public()
  @HttpCode(200)
  sync(@Req() req: RequestWithActor, @Body({ schema: syncBatchSchema }) dto: Out<typeof syncBatchSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.syncer.sync(t, d, dto, { requestId: String(req.id ?? ''), ip: req.ip ?? null });
  }

  @Post('activate')
  @HttpCode(200)
  @RequirePermission(P.posSale.create)
  activate(@CurrentActor() a: Actor, @Body({ schema: terminalActivateSchema }) dto: Out<typeof terminalActivateSchema>) {
    return this.terminals.activate(a, dto);
  }

  @Get('context')
  @RequirePermission(P.posSale.create)
  context(@CurrentActor() a: Actor, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sessions.context(a, t, d);
  }

  @Get('catalog')
  @RequirePermission(P.posSale.create)
  catalog(@CurrentActor() a: Actor, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sales.catalog(a, t, d);
  }

  @Get('quick-items')
  @RequirePermission(P.posSale.create)
  quickItems(@CurrentActor() a: Actor, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sales.quick(a, t, d);
  }

  @Get('customers')
  @RequirePermission(P.posSale.create)
  customers(@CurrentActor() a: Actor, @Query({ schema: z.object({ q: z.string().trim().max(60).default('') }) }) q: { q: string }, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sales.customers(a, t, d, q.q);
  }

  @Post('overrides')
  @HttpCode(200)
  @RequirePermission(P.posSale.create)
  override(@CurrentActor() a: Actor, @Body({ schema: overrideRequestSchema }) dto: Out<typeof overrideRequestSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.terminals.override(a, t, d, dto);
  }

  // ── Day & session ──
  @Post('days/open')
  @HttpCode(200)
  @RequirePermission(P.posSession.manage)
  openDay(@CurrentActor() a: Actor, @Body({ schema: dayOpenSchema }) dto: Out<typeof dayOpenSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sessions.openDay(a, t, d, dto.clientId);
  }

  @Post('days/close')
  @HttpCode(200)
  @RequirePermission(P.posSession.manage)
  closeDay(@CurrentActor() a: Actor, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sessions.closeDay(a, t, d);
  }

  @Post('sessions/open')
  @HttpCode(200)
  @RequirePermission(P.posSession.manage)
  openSession(@CurrentActor() a: Actor, @Body({ schema: sessionOpenSchema }) dto: Out<typeof sessionOpenSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sessions.openSession(a, t, d, dto);
  }

  @Post('sessions/close')
  @HttpCode(200)
  @RequirePermission(P.posSession.manage)
  closeSession(@CurrentActor() a: Actor, @Body({ schema: sessionCloseSchema }) dto: Out<typeof sessionCloseSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sessions.closeSession(a, t, d, dto);
  }

  @Get('sessions/current')
  @RequirePermission(P.posSession.manage)
  current(@CurrentActor() a: Actor, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sessions.xReport(a, t, d);
  }

  @Post('cash-moves')
  @HttpCode(200)
  @RequirePermission(P.posSession.manage)
  cashMove(@CurrentActor() a: Actor, @Body({ schema: cashMoveSchema }) dto: Out<typeof cashMoveSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sessions.cashMove(a, t, d, dto);
  }

  // ── Sales & returns ──
  @Post('sales/preview')
  @HttpCode(200)
  @RequirePermission(P.posSale.create)
  preview(@CurrentActor() a: Actor, @Body({ schema: salePreviewSchema }) dto: Out<typeof salePreviewSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sales.preview(a, t, d, dto);
  }

  @Post('sales')
  @RequirePermission(P.posSale.create)
  createSale(@CurrentActor() a: Actor, @Body({ schema: saleInputSchema }) dto: Out<typeof saleInputSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sales.create(a, t, d, dto);
  }

  @Get('sales/by-no/:docNo')
  @RequirePermission(P.posSale.create)
  byNumber(@CurrentActor() a: Actor, @Param('docNo', { schema: z.string().trim().min(3).max(48) }) docNo: string, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sales.byNumber(a, t, d, docNo);
  }

  @Get('sales/:id')
  @RequirePermission(P.posSale.create)
  getSale(@CurrentActor() a: Actor, @Param('id', id) sid: string) {
    return this.sales.get(a, sid);
  }

  @Post('returns')
  @RequirePermission(P.posSale.create)
  createReturn(@CurrentActor() a: Actor, @Body({ schema: posReturnInputSchema }) dto: Out<typeof posReturnInputSchema>, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.returns.create(a, t, d, dto);
  }

  @Get('returns/:id')
  @RequirePermission(P.posSale.create)
  getReturn(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    return this.returns.get(a, rid);
  }

  @Get('vouchers/:code')
  @RequirePermission(P.posSale.create)
  voucher(@CurrentActor() a: Actor, @Param('code', { schema: z.string().trim().min(4).max(20) }) code: string, @Headers(T) t?: string, @Headers(D) d?: string) {
    return this.sales.voucher(a, t, d, code);
  }
}

/** Store back-office (`/store`): terminals, providers, sessions & Z, money, reports (spec m7 P1, P6, P8). */
@Controller('store')
export class StoreController {
  constructor(
    private readonly terminals: TerminalsService,
    private readonly sessions: SessionsService,
    private readonly sales: PosSalesService,
    private readonly returns: PosReturnsService,
    private readonly money: PosMoneyService,
    private readonly reports: PosReportsService,
    private readonly issues: PosIssuesService,
    private readonly controls: PosControlsService,
  ) {}

  // ── Kontrol kasir (M7c, C12) ──
  @Get('control')
  @RequirePermission(P.posReport.view)
  control(@CurrentActor() a: Actor, @Query({ schema: controlQuerySchema }) q: Out<typeof controlQuerySchema>) {
    return this.controls.report(a, q);
  }

  @Get('control/detail')
  @RequirePermission(P.posReport.view)
  controlDetail(@CurrentActor() a: Actor, @Query({ schema: z.object({ branchId: z.uuid(), cashierId: z.uuid(), date: z.iso.date() }) }) q: { branchId: string; cashierId: string; date: string }) {
    return this.controls.detail(a, q);
  }

  // ── Perlu dicek (M7b, POS-R18) ──
  @Get('sync-issues')
  @RequirePermission(P.posReport.view)
  listIssues(@CurrentActor() a: Actor, @Query({ schema: syncIssueQuerySchema }) q: Out<typeof syncIssueQuerySchema>) {
    return this.issues.list(a, q);
  }

  @Post('sync-issues/:id/resolve')
  @HttpCode(204)
  @RequirePermission(P.posCash.manage)
  resolveIssue(@CurrentActor() a: Actor, @Param('id', id) iid: string, @Body({ schema: syncIssueResolveSchema }) dto: Out<typeof syncIssueResolveSchema>) {
    return this.issues.resolve(a, iid, dto.note);
  }

  @Get('stores')
  @RequirePermission(P.posReport.view)
  stores(@CurrentActor() a: Actor) {
    return this.terminals.stores(a);
  }

  // ── Terminals ──
  @Get('terminals')
  @RequirePermission(P.posTerminal.manage)
  listTerminals(@CurrentActor() a: Actor, @Query({ schema: page }) q: Page) {
    return this.terminals.list(a, q.branchId);
  }

  @Post('terminals')
  @RequirePermission(P.posTerminal.manage)
  createTerminal(@CurrentActor() a: Actor, @Body({ schema: terminalInputSchema }) dto: Out<typeof terminalInputSchema>) {
    return this.terminals.create(a, dto);
  }

  @Put('terminals/:id')
  @RequirePermission(P.posTerminal.manage)
  updateTerminal(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Body({ schema: terminalInputSchema }) dto: Out<typeof terminalInputSchema>) {
    return this.terminals.update(a, tid, dto);
  }

  @Post('terminals/:id/activation')
  @HttpCode(200)
  @RequirePermission(P.posTerminal.manage)
  activation(@CurrentActor() a: Actor, @Param('id', id) tid: string) {
    return this.terminals.issueActivation(a, tid);
  }

  @Post('terminals/:id/revoke')
  @HttpCode(200)
  @RequirePermission(P.posTerminal.manage)
  revoke(@CurrentActor() a: Actor, @Param('id', id) tid: string) {
    return this.terminals.revoke(a, tid);
  }

  // ── Providers ──
  @Get('providers')
  @RequirePermission(P.posReport.view)
  providers(@CurrentActor() a: Actor) {
    return this.terminals.providers(a);
  }

  @Post('providers')
  @RequirePermission(P.posProvider.manage)
  createProvider(@CurrentActor() a: Actor, @Body({ schema: providerInputSchema }) dto: Out<typeof providerInputSchema>) {
    return this.terminals.saveProvider(a, null, dto);
  }

  @Put('providers/:id')
  @RequirePermission(P.posProvider.manage)
  updateProvider(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Body({ schema: providerInputSchema }) dto: Out<typeof providerInputSchema>) {
    return this.terminals.saveProvider(a, pid, dto);
  }

  // ── Sessions & Z ──
  @Get('sessions')
  @RequirePermission(P.posReport.view)
  listSessions(@CurrentActor() a: Actor, @Query({ schema: page }) q: Page) {
    return this.sessions.list(a, { ...q, from: q.from || undefined, to: q.to || undefined });
  }

  @Get('sessions/:id')
  @RequirePermission(P.posReport.view)
  getSession(@CurrentActor() a: Actor, @Param('id', id) sid: string) {
    return this.sessions.get(a, sid);
  }

  @Get('sessions/:id/moves')
  @RequirePermission(P.posReport.view)
  moves(@CurrentActor() a: Actor, @Param('id', id) sid: string) {
    return this.sessions.moves(a, sid);
  }

  @Post('sessions/:id/verify')
  @HttpCode(200)
  @RequirePermission(P.posCash.manage)
  verify(@CurrentActor() a: Actor, @Param('id', id) sid: string, @Body({ schema: sessionVerifySchema }) dto: Out<typeof sessionVerifySchema>) {
    return this.sessions.verify(a, sid, dto.note);
  }

  @Post('sessions/:id/close')
  @HttpCode(200)
  @RequirePermission(P.posCash.manage)
  forceClose(@CurrentActor() a: Actor, @Param('id', id) sid: string, @Body({ schema: sessionCloseSchema }) dto: Out<typeof sessionCloseSchema>) {
    return this.sessions.forceClose(a, sid, dto);
  }

  @Get('moves/:id/photo')
  @RequirePermission(P.posReport.view)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=300')
  async photo(@CurrentActor() a: Actor, @Param('id', id) mid: string) {
    const f = await this.sessions.attachment(a, mid);
    return new StreamableFile(Buffer.from(f.data), { type: f.mime, disposition: 'inline' });
  }

  @Get('days/:id/z')
  @RequirePermission(P.posReport.view)
  z(@CurrentActor() a: Actor, @Param('id', id) did: string) {
    return this.sessions.dayReport(a, did);
  }

  // ── Receipts ──
  @Get('sales')
  @RequirePermission(P.posReport.view)
  listSales(@CurrentActor() a: Actor, @Query({ schema: saleListQuerySchema }) q: SaleListQuery) {
    return this.sales.list(a, q);
  }

  @Get('sales/:id')
  @RequirePermission(P.posReport.view)
  getSale(@CurrentActor() a: Actor, @Param('id', id) sid: string) {
    return this.sales.get(a, sid);
  }

  @Get('returns/:id')
  @RequirePermission(P.posReport.view)
  getReturn(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    return this.returns.get(a, rid);
  }

  @Get('vouchers')
  @RequirePermission(P.posReport.view)
  vouchers(@CurrentActor() a: Actor, @Query({ schema: page }) q: Page) {
    return this.sales.vouchers(a, q);
  }

  // ── Money ──
  @Get('safe')
  @RequirePermission(P.posCash.manage)
  safe(@CurrentActor() a: Actor, @Query({ schema: z.object({ branchId: z.uuid('Pilih toko') }) }) q: { branchId: string }) {
    return this.money.safeBalance(a, q.branchId);
  }

  @Get('banks')
  @RequirePermission(P.posCash.manage)
  banks(@CurrentActor() a: Actor) {
    return this.money.banks(a);
  }

  @Get('deposits')
  @RequirePermission(P.posCash.manage)
  deposits(@CurrentActor() a: Actor, @Query({ schema: page }) q: Page) {
    return this.money.deposits(a, q);
  }

  @Post('deposits')
  @RequirePermission(P.posCash.manage)
  deposit(@CurrentActor() a: Actor, @Body({ schema: storeDepositSchema }) dto: Out<typeof storeDepositSchema>) {
    return this.money.deposit(a, dto);
  }

  @Get('settlements/preview')
  @RequirePermission(P.posSettlement.manage)
  preview(@CurrentActor() a: Actor, @Query({ schema: settlementQuerySchema }) q: Out<typeof settlementQuerySchema>) {
    return this.money.preview(a, q);
  }

  @Get('settlements')
  @RequirePermission(P.posSettlement.manage)
  settlements(@CurrentActor() a: Actor, @Query({ schema: page }) q: Page) {
    return this.money.settlements(a, q);
  }

  @Post('settlements')
  @RequirePermission(P.posSettlement.manage)
  settle(@CurrentActor() a: Actor, @Body({ schema: settlementInputSchema }) dto: Out<typeof settlementInputSchema>) {
    return this.money.settle(a, dto);
  }

  // ── Reports ──
  @Get('summary')
  @RequirePermission(P.posReport.view)
  summary(@CurrentActor() a: Actor) {
    return this.reports.summary(a);
  }

  @Get('reports/sales')
  @RequirePermission(P.posReport.view)
  report(@CurrentActor() a: Actor, @Query({ schema: posReportQuerySchema }) q: Out<typeof posReportQuerySchema>) {
    return this.reports.report(a, q);
  }

  @Get('reports/overrides')
  @RequirePermission(P.posReport.view)
  overrides(@CurrentActor() a: Actor, @Query({ schema: posReportQuerySchema }) q: Out<typeof posReportQuerySchema>) {
    return this.reports.overrides(a, q);
  }
}
