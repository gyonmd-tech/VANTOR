import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  copyWeekSchema,
  decisionSchema,
  holidayInputSchema,
  P,
  scheduleSetSchema,
  shiftInputSchema,
  shiftUpdateSchema,
  type CopyWeekInput,
  type DecisionInput,
  type HolidayDto,
  type HolidayInput,
  type HrRequestDto,
  type HrRequestKind,
  type HrRequestStatus,
  type ScheduleDraftDto,
  type ScheduleEntryDto,
  type ScheduleSetInput,
  type ShiftDto,
  type ShiftInput,
  type ShiftUpdateInput,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { HrScheduleService } from './schedule.service.js';
import { HrRequestsService } from './requests.service.js';

const uuid = { schema: z.uuid() };
const isoDate = { schema: z.iso.date() };
export const rangeQuerySchema = z.object({ from: z.iso.date(), to: z.iso.date() });
const scheduleQuerySchema = rangeQuerySchema.extend({
  employeeIds: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : undefined))
    .pipe(z.array(z.uuid()).max(500).optional()),
});
const requestQuerySchema = z.object({ status: z.enum(['MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN']).optional(), kind: z.enum(['CUTI', 'LEMBUR', 'TUKAR', 'KOREKSI', 'DATA']).optional() });

/** HRD › Jadwal (M10 B4): shifts, holiday calendar, schedule draft & publish, HR view of requests. */
@Controller('hr')
export class HrScheduleController {
  constructor(
    private readonly schedule: HrScheduleService,
    private readonly requests: HrRequestsService,
  ) {}

  @Get('shifts')
  @RequirePermission(P.hr.view)
  shifts(@CurrentActor() a: Actor): Promise<ShiftDto[]> {
    return this.schedule.shifts(a.companyId);
  }

  @Post('shifts')
  @RequirePermission(P.hr.schedule)
  createShift(@CurrentActor() a: Actor, @Body({ schema: shiftInputSchema }) body: ShiftInput): Promise<ShiftDto> {
    return this.schedule.createShift(a, body);
  }

  @Patch('shifts/:id')
  @RequirePermission(P.hr.schedule)
  updateShift(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: shiftUpdateSchema }) body: ShiftUpdateInput): Promise<ShiftDto> {
    return this.schedule.updateShift(a, id, body);
  }

  @Get('holidays')
  @RequirePermission(P.hr.view)
  holidays(@CurrentActor() a: Actor): Promise<HolidayDto[]> {
    return this.schedule.holidays(a.companyId);
  }

  @Post('holidays')
  @RequirePermission(P.hr.schedule)
  addHoliday(@CurrentActor() a: Actor, @Body({ schema: holidayInputSchema }) body: HolidayInput): Promise<HolidayDto[]> {
    return this.schedule.addHoliday(a, body);
  }

  @Delete('holidays/:date')
  @RequirePermission(P.hr.schedule)
  removeHoliday(@CurrentActor() a: Actor, @Param('date', isoDate) date: string): Promise<HolidayDto[]> {
    return this.schedule.removeHoliday(a, date);
  }

  @Get('schedule')
  @RequirePermission(P.hr.view)
  list(@CurrentActor() a: Actor, @Query({ schema: scheduleQuerySchema }) q: { from: string; to: string; employeeIds?: string[] }): Promise<ScheduleEntryDto[]> {
    return this.schedule.schedule(a, q.from, q.to, q.employeeIds);
  }

  @Get('schedule/draft')
  @RequirePermission(P.hr.view)
  draft(@CurrentActor() a: Actor): Promise<ScheduleDraftDto> {
    return this.schedule.draft(a.companyId);
  }

  @Put('schedule')
  @RequirePermission(P.hr.schedule)
  set(@CurrentActor() a: Actor, @Body({ schema: scheduleSetSchema }) body: ScheduleSetInput): Promise<ScheduleDraftDto> {
    return this.schedule.setShift(a, body);
  }

  @Post('schedule/copy-week')
  @HttpCode(200)
  @RequirePermission(P.hr.schedule)
  copyWeek(@CurrentActor() a: Actor, @Body({ schema: copyWeekSchema }) body: CopyWeekInput): Promise<ScheduleDraftDto> {
    return this.schedule.copyWeek(a, body);
  }

  @Post('schedule/publish')
  @HttpCode(200)
  @RequirePermission(P.hr.schedule)
  publish(@CurrentActor() a: Actor): Promise<ScheduleDraftDto> {
    return this.schedule.publish(a);
  }

  @Get('requests')
  @RequirePermission(P.hr.view)
  requestList(@CurrentActor() a: Actor, @Query({ schema: requestQuerySchema }) q: { status?: HrRequestStatus; kind?: HrRequestKind }): Promise<HrRequestDto[]> {
    return this.requests.list(a, q);
  }

  @Post('requests/:id/decide')
  @HttpCode(200)
  @RequirePermission(P.hr.decide)
  decide(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: decisionSchema }) body: DecisionInput): Promise<HrRequestDto> {
    return this.requests.decide(a, id, body);
  }
}
