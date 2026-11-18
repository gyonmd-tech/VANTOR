import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { decisionSchema, P, swapRequestSchema, type DecisionInput, type HrRequestDto, type ScheduleEntryDto, type SwapRequestInput } from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { HrScheduleService } from './schedule.service.js';
import { HrRequestsService } from './requests.service.js';
import { rangeQuerySchema } from './schedule.controller.js';

const uuid = { schema: z.uuid() };

/** Absensi (M10 B4): the signed-in employee's own schedule and requests, and decisions waiting for them. */
@Controller('absensi')
export class AbsensiController {
  constructor(
    private readonly schedule: HrScheduleService,
    private readonly requests: HrRequestsService,
  ) {}

  /** My published schedule (HR drafts stay hidden until "Terbitkan"). */
  @Get('schedule')
  @RequirePermission(P.attendance.self)
  async mySchedule(@CurrentActor() a: Actor, @Query({ schema: rangeQuerySchema }) q: { from: string; to: string }): Promise<ScheduleEntryDto[]> {
    const me = await this.requests.me(a);
    return this.schedule.published(a.companyId, [me.id], q.from, q.to);
  }

  @Get('requests')
  @RequirePermission(P.attendance.self)
  mine(@CurrentActor() a: Actor): Promise<HrRequestDto[]> {
    return this.requests.mine(a);
  }

  @Post('requests/swap')
  @RequirePermission(P.attendance.self)
  swap(@CurrentActor() a: Actor, @Body({ schema: swapRequestSchema }) body: SwapRequestInput): Promise<HrRequestDto> {
    return this.requests.submitSwap(a, body);
  }

  @Post('requests/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.attendance.self)
  cancel(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<HrRequestDto> {
    return this.requests.cancel(a, id);
  }

  /** Requests whose open step is mine (as the colleague in a swap, or as supervisor). */
  @Get('approvals')
  @RequirePermission(P.attendance.self)
  approvals(@CurrentActor() a: Actor): Promise<HrRequestDto[]> {
    return this.requests.waitingForMe(a);
  }

  @Post('requests/:id/decide')
  @HttpCode(200)
  @RequirePermission(P.attendance.self)
  decide(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: decisionSchema }) body: DecisionInput): Promise<HrRequestDto> {
    return this.requests.decide(a, id, body);
  }
}
