import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  correctionRequestSchema,
  decisionSchema,
  P,
  swapRequestSchema,
  tapSchema,
  type AttendanceDayDto,
  type AttendanceEventDto,
  type CorrectionRequestInput,
  type DecisionInput,
  type HrEmployeeRowDto,
  type HrOrgLookupsDto,
  type HrRequestDto,
  type ScheduleEntryDto,
  type ShiftDto,
  type SwapRequestInput,
  type TapInput,
  type TapResultDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { HrScheduleService } from './schedule.service.js';
import { HrRequestsService } from './requests.service.js';
import { HrAttendanceService } from './attendance.service.js';
import { HrEmployeesService } from './employees.service.js';
import { rangeQuerySchema } from './schedule.controller.js';
import { selfEmployee } from './self.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { HrOrgService } from './org.service.js';

const uuid = { schema: z.uuid() };

/** Absensi (M10 B4–B5): the signed-in employee's own day, taps, schedule and requests; Tim saya. */
@Controller('absensi')
export class AbsensiController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly schedule: HrScheduleService,
    private readonly requests: HrRequestsService,
    private readonly attendance: HrAttendanceService,
    private readonly employees: HrEmployeesService,
    private readonly org: HrOrgService,
  ) {}

  /** What the phone screens need: today, branches, organisation names, shifts, holidays. */
  @Get('lookups')
  @RequirePermission(P.attendance.self)
  async lookups(@CurrentActor() a: Actor): Promise<HrOrgLookupsDto> {
    const L = await this.org.lookups(a);
    return { ...L, customFields: L.customFields.filter((f) => f.selfService && !f.sensitive && !f.archived) };
  }

  /** Data saya. */
  @Get('me')
  @RequirePermission(P.attendance.self)
  async me(@CurrentActor() a: Actor): Promise<HrEmployeeRowDto> {
    const me = await selfEmployee(this.prisma, a);
    return this.employees.self(a, me.id);
  }

  /** People in my branch (swap partner picker). */
  @Get('colleagues')
  @RequirePermission(P.attendance.self)
  async colleagues(@CurrentActor() a: Actor): Promise<HrEmployeeRowDto[]> {
    const me = await selfEmployee(this.prisma, a);
    return this.employees.colleagues(a, me.branchId);
  }

  @Get('today')
  @RequirePermission(P.attendance.self)
  today(@CurrentActor() a: Actor): Promise<{ day: AttendanceDayDto; events: AttendanceEventDto[]; shift: ShiftDto | null }> {
    return this.attendance.myToday(a);
  }

  @Get('days')
  @RequirePermission(P.attendance.self)
  days(@CurrentActor() a: Actor, @Query({ schema: rangeQuerySchema }) q: { from: string; to: string }): Promise<AttendanceDayDto[]> {
    return this.attendance.myDays(a, q.from, q.to);
  }

  @Post('tap')
  @HttpCode(200)
  @RequirePermission(P.attendance.self)
  tap(@CurrentActor() a: Actor, @Body({ schema: tapSchema }) body: TapInput): Promise<TapResultDto> {
    return this.attendance.tap(a, body);
  }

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

  @Post('requests/correction')
  @RequirePermission(P.attendance.self)
  correction(@CurrentActor() a: Actor, @Body({ schema: correctionRequestSchema }) body: CorrectionRequestInput): Promise<HrRequestDto> {
    return this.requests.submitCorrection(a, body);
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

  /** Tim saya: people I lead (masked as for a supervisor), their day today, what waits for me. */
  @Get('team')
  @RequirePermission(P.attendance.team)
  async team(@CurrentActor() a: Actor): Promise<{ members: HrEmployeeRowDto[]; today: AttendanceDayDto[]; waiting: HrRequestDto[] }> {
    const t = await this.attendance.team(a);
    const [members, waiting] = await Promise.all([this.employees.rowsFor(a, t.members), this.requests.waitingForMe(a)]);
    return { members, today: t.today, waiting };
  }
}
