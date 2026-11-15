import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  P,
  approveTransferSchema,
  countEntriesSchema,
  createAdjustmentSchema,
  createCountSchema,
  createTransferSchema,
  docListQuerySchema,
  nearExpiryQuerySchema,
  receiveTransferSchema,
  reorderRuleInputSchema,
  reorderProposalBatchSchema,
  reorderProposalDecisionSchema,
  reorderProposalQuerySchema,
  stockCardQuerySchema,
  stockQuerySchema,
  summaryQuerySchema,
  versionNoteSchema,
  type ApproveTransferDto,
  type CountEntriesDto,
  type CreateAdjustmentDto,
  type CreateCountDto,
  type CreateTransferDto,
  type DocListQuery,
  type NearExpiryQuery,
  type ReceiveTransferDto,
  type ReorderRuleInputDto,
  type StockCardQuery,
  type StockQuery,
  type SummaryQuery,
  type VersionNoteDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { AdjustmentsService } from '../application/adjustments.service.js';
import { CountsService } from '../application/counts.service.js';
import { StockQueriesService } from '../application/stock-queries.service.js';
import { SummaryService } from '../application/summary.service.js';
import { TransfersService } from '../application/transfers.service.js';
import { ProposalsService } from '../application/proposals.service.js';

type Out<T extends z.ZodType> = z.output<T>;

const id = { schema: z.uuid('ID tidak valid') };
const whQuery = { schema: z.object({ warehouseId: z.union([z.uuid(), z.literal('')]).optional().transform((v) => v || undefined) }) };
const scanQuery = { schema: z.object({ code: z.string().trim().min(1).max(64) }) };
const batchQuery = { schema: z.object({ productId: z.uuid(), warehouseId: z.uuid() }) };
const reorderQuery = {
  schema: z.object({
    warehouseId: z.union([z.uuid(), z.literal('')]).optional().transform((v) => v || undefined),
    onlyNeeded: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  }),
};

@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly queries: StockQueriesService,
    private readonly transfers: TransfersService,
    private readonly counts: CountsService,
    private readonly adjustments: AdjustmentsService,
    private readonly summaries: SummaryService,
    private readonly proposals: ProposalsService,
  ) {}

  // ── Stock & reports ──────────────────────────────────────────────────────
  @Get('warehouses')
  @RequirePermission(P.stock.view)
  warehouses(@CurrentActor() a: Actor) {
    return this.queries.warehouses(a);
  }

  /** Role dashboards: KPIs, flow, open work, top exceptions. */
  @Get('summary')
  @RequirePermission(P.stock.view)
  summary(@CurrentActor() a: Actor, @Query({ schema: summaryQuerySchema }) q: SummaryQuery) {
    return this.summaries.summary(a, q);
  }

  @Get('stock')
  @RequirePermission(P.stock.view)
  stock(@CurrentActor() a: Actor, @Query({ schema: stockQuerySchema }) q: StockQuery) {
    return this.queries.stock(a, q);
  }

  @Get('stock-card')
  @RequirePermission(P.stock.view)
  stockCard(@CurrentActor() a: Actor, @Query({ schema: stockCardQuerySchema }) q: StockCardQuery) {
    return this.queries.stockCard(a, q);
  }

  @Get('exceptions')
  @RequirePermission(P.stock.view)
  exceptions(@CurrentActor() a: Actor, @Query(whQuery) q: { warehouseId?: string }) {
    return this.queries.exceptions(a, q.warehouseId);
  }

  @Get('near-expiry')
  @RequirePermission(P.stock.view)
  nearExpiry(@CurrentActor() a: Actor, @Query({ schema: nearExpiryQuerySchema }) q: NearExpiryQuery) {
    return this.queries.nearExpiry(a, q);
  }

  @Get('scan')
  @RequirePermission(P.stock.view)
  scan(@CurrentActor() a: Actor, @Query(scanQuery) q: { code: string }) {
    return this.queries.scan(a, q.code);
  }

  @Get('batches')
  @RequirePermission(P.stock.view)
  batches(@CurrentActor() a: Actor, @Query(batchQuery) q: { productId: string; warehouseId: string }) {
    return this.queries.batches(a, q.productId, q.warehouseId);
  }

  // ── Transfers ────────────────────────────────────────────────────────────
  @Get('transfers')
  @RequirePermission(P.stock.view)
  listTransfers(@CurrentActor() a: Actor, @Query({ schema: docListQuerySchema }) q: DocListQuery) {
    return this.transfers.list(a, q);
  }

  @Get('transfers/:id')
  @RequirePermission(P.stock.view)
  getTransfer(@CurrentActor() a: Actor, @Param('id', id) transferId: string) {
    return this.transfers.get(a, transferId);
  }

  @Post('transfers/request')
  @RequirePermission(P.transfer.request)
  requestTransfer(@CurrentActor() a: Actor, @Body({ schema: createTransferSchema }) dto: CreateTransferDto) {
    return this.transfers.request(a, dto);
  }

  @Post('transfers')
  @RequirePermission(P.transfer.manage)
  pushTransfer(@CurrentActor() a: Actor, @Body({ schema: createTransferSchema }) dto: CreateTransferDto) {
    return this.transfers.push(a, dto);
  }

  @Post('transfers/:id/approve')
  @HttpCode(200)
  @RequirePermission(P.transfer.manage)
  approve(@CurrentActor() a: Actor, @Param('id', id) transferId: string, @Body({ schema: approveTransferSchema }) dto: ApproveTransferDto) {
    return this.transfers.approve(a, transferId, dto);
  }

  @Post('transfers/:id/reject')
  @HttpCode(200)
  @RequirePermission(P.transfer.manage)
  reject(@CurrentActor() a: Actor, @Param('id', id) transferId: string, @Body({ schema: versionNoteSchema }) dto: VersionNoteDto) {
    return this.transfers.reject(a, transferId, dto);
  }

  /** Requester or manager — checked in the service. */
  @Post('transfers/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.stock.view)
  cancel(@CurrentActor() a: Actor, @Param('id', id) transferId: string, @Body({ schema: versionNoteSchema }) dto: VersionNoteDto) {
    return this.transfers.cancel(a, transferId, dto);
  }

  @Post('transfers/:id/ship')
  @HttpCode(200)
  @RequirePermission(P.transfer.manage)
  ship(@CurrentActor() a: Actor, @Param('id', id) transferId: string, @Body({ schema: versionNoteSchema }) dto: VersionNoteDto) {
    return this.transfers.ship(a, transferId, dto);
  }

  @Post('transfers/:id/receive')
  @HttpCode(200)
  @RequirePermission(P.transfer.receive)
  receive(@CurrentActor() a: Actor, @Param('id', id) transferId: string, @Body({ schema: receiveTransferSchema }) dto: ReceiveTransferDto) {
    return this.transfers.receive(a, transferId, dto);
  }

  // ── Stock counts ─────────────────────────────────────────────────────────
  @Get('counts')
  @RequirePermission(P.stock.view)
  listCounts(@CurrentActor() a: Actor, @Query({ schema: docListQuerySchema }) q: DocListQuery) {
    return this.counts.list(a, q);
  }

  @Get('counts/:id')
  @RequirePermission(P.stock.view)
  getCount(@CurrentActor() a: Actor, @Param('id', id) countId: string) {
    return this.counts.get(a, countId);
  }

  @Post('counts')
  @RequirePermission(P.count.manage)
  createCount(@CurrentActor() a: Actor, @Body({ schema: createCountSchema }) dto: CreateCountDto) {
    return this.counts.create(a, dto);
  }

  @Post('counts/:id/entries')
  @HttpCode(200)
  @RequirePermission(P.count.manage)
  enter(@CurrentActor() a: Actor, @Param('id', id) countId: string, @Body({ schema: countEntriesSchema }) dto: CountEntriesDto) {
    return this.counts.enter(a, countId, dto);
  }

  @Post('counts/:id/submit')
  @HttpCode(200)
  @RequirePermission(P.count.manage)
  submitCount(@CurrentActor() a: Actor, @Param('id', id) countId: string) {
    return this.counts.submit(a, countId);
  }

  @Post('counts/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.count.manage)
  cancelCount(@CurrentActor() a: Actor, @Param('id', id) countId: string) {
    return this.counts.cancel(a, countId);
  }

  // ── Adjustments ──────────────────────────────────────────────────────────
  @Get('adjustments')
  @RequirePermission(P.stock.view)
  listAdjustments(@CurrentActor() a: Actor, @Query({ schema: docListQuerySchema }) q: DocListQuery) {
    return this.adjustments.list(a, q);
  }

  @Get('adjustments/:id')
  @RequirePermission(P.stock.view)
  getAdjustment(@CurrentActor() a: Actor, @Param('id', id) adjId: string) {
    return this.adjustments.get(a, adjId);
  }

  @Post('adjustments')
  @RequirePermission(P.adjustment.create)
  createAdjustment(@CurrentActor() a: Actor, @Body({ schema: createAdjustmentSchema }) dto: CreateAdjustmentDto) {
    return this.adjustments.create(a, dto);
  }

  // ── Reorder ──────────────────────────────────────────────────────────────
  @Get('reorder')
  @RequirePermission(P.stock.view)
  reorder(@CurrentActor() a: Actor, @Query(reorderQuery) q: { warehouseId?: string; onlyNeeded: boolean }) {
    return this.queries.reorder(a, q);
  }

  @Put('reorder/rules')
  @RequirePermission(P.reorder.manage)
  setRule(@CurrentActor() a: Actor, @Body({ schema: reorderRuleInputSchema }) dto: ReorderRuleInputDto) {
    return this.queries.setRule(a, dto);
  }

  // ── M8: forecast-based min/max proposals (spec D8) ──
  @Post('reorder-proposals')
  @HttpCode(201)
  @RequirePermission(P.reorder.propose)
  propose(@CurrentActor() a: Actor, @Body({ schema: reorderProposalBatchSchema }) dto: Out<typeof reorderProposalBatchSchema>) {
    return this.proposals.propose(a, dto);
  }

  @Get('reorder-proposals')
  @RequirePermission(P.stock.view)
  listProposals(@CurrentActor() a: Actor, @Query({ schema: reorderProposalQuerySchema }) q: Out<typeof reorderProposalQuerySchema>) {
    return this.proposals.list(a, q);
  }

  @Post('reorder-proposals/decide')
  @HttpCode(200)
  @RequirePermission(P.reorder.approve)
  decideProposals(@CurrentActor() a: Actor, @Body({ schema: reorderProposalDecisionSchema }) dto: Out<typeof reorderProposalDecisionSchema>) {
    return this.proposals.decide(a, dto);
  }

  @Delete('reorder/rules/:id')
  @HttpCode(204)
  @RequirePermission(P.reorder.manage)
  async removeRule(@CurrentActor() a: Actor, @Param('id', id) ruleId: string) {
    await this.queries.removeRule(a, ruleId);
  }
}

