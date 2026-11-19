import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  branchAttendanceSchema,
  confirmAbsentSchema,
  deviceInputSchema,
  fixDaySchema,
  hrSettingsPatchSchema,
  leadCheckSchema,
  machineImportSchema,
  machinePushSchema,
  mapPinSchema,
  monthSchema,
  P,
  type AttendanceDayDto,
  type AttendanceEventDto,
  type AttendancePointDto,
  type BranchAttendanceInput,
  type DeviceDto,
  type DeviceInput,
  type DeviceTokenDto,
  type FixDayInput,
  type HrBranchDto,
  type HrSettingsDto,
  type HrSettingsPatch,
  type MachineImportInput,
  type MachineIngestDto,
  type MachinePinDto,
  type MachinePushInput,
  type MapPinInput,
  type MonthRowDto,
  type PeriodStateDto,
} from '@vantor/contracts';
import { CurrentActor, Public, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { HrAttendanceService } from './attendance.service.js';
import { HrSettingsService } from './settings.service.js';
import { HrMachinesService } from './machines.service.js';
import { rangeQuerySchema } from './schedule.controller.js';

const uuid = { schema: z.uuid() };
const month = { schema: monthSchema };
const ids = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').filter(Boolean) : undefined))
  .pipe(z.array(z.uuid()).max(1000).optional());
const dayQuerySchema = z.object({ date: z.iso.date(), employeeIds: ids });
const oneRangeSchema = rangeQuerySchema.extend({ employeeId: z.uuid() });

/** HRD › Kehadiran, Rekap, Pengaturan & Mesin absensi (M10 B5). */
@Controller('hr')
export class HrAttendanceController {
  constructor(
    private readonly attendance: HrAttendanceService,
    private readonly settings: HrSettingsService,
    private readonly machines: HrMachinesService,
  ) {}

  @Get('attendance/days')
  @RequirePermission(P.hr.attendance)
  days(@CurrentActor() a: Actor, @Query({ schema: dayQuerySchema }) q: { date: string; employeeIds?: string[] }): Promise<AttendanceDayDto[]> {
    return this.attendance.days(a.companyId, q.date, q.employeeIds);
  }

  @Get('attendance/range')
  @RequirePermission(P.hr.view)
  range(@CurrentActor() a: Actor, @Query({ schema: oneRangeSchema }) q: { from: string; to: string; employeeId: string }): Promise<AttendanceDayDto[]> {
    return this.attendance.range(a.companyId, q.employeeId, q.from, q.to);
  }

  @Get('attendance/events')
  @RequirePermission(P.hr.attendance)
  events(@CurrentActor() a: Actor, @Query({ schema: z.object({ date: z.iso.date() }) }) q: { date: string }): Promise<AttendanceEventDto[]> {
    return this.attendance.events(a.companyId, q.date);
  }

  @Get('attendance/series')
  @RequirePermission(P.hr.attendance)
  series(@CurrentActor() a: Actor, @Query({ schema: rangeQuerySchema }) q: { from: string; to: string }): Promise<AttendancePointDto[]> {
    return this.attendance.series(a.companyId, q.from, q.to);
  }

  @Get('attendance/recap/:month')
  @RequirePermission(P.hr.attendance)
  recap(@CurrentActor() a: Actor, @Param('month', month) m: string): Promise<MonthRowDto[]> {
    return this.attendance.recap(a.companyId, m);
  }

  @Post('attendance/fix')
  @RequirePermission(P.hr.manage)
  fix(@CurrentActor() a: Actor, @Body({ schema: fixDaySchema }) body: FixDayInput): Promise<AttendanceEventDto> {
    return this.attendance.fix(a, body);
  }

  @Get('periods/:month')
  @RequirePermission(P.hr.attendance)
  period(@CurrentActor() a: Actor, @Param('month', month) m: string): Promise<PeriodStateDto> {
    return this.attendance.period(a.companyId, m);
  }

  @Put('periods/:month/leads')
  @RequirePermission(P.hr.manage)
  lead(@CurrentActor() a: Actor, @Param('month', month) m: string, @Body({ schema: leadCheckSchema }) body: { leadId: string; checked: boolean }): Promise<PeriodStateDto> {
    return this.attendance.setLeadChecked(a, m, body.leadId, body.checked);
  }

  @Post('periods/:month/confirm-absent')
  @HttpCode(200)
  @RequirePermission(P.hr.manage)
  confirmAbsent(@CurrentActor() a: Actor, @Param('month', month) m: string, @Body({ schema: confirmAbsentSchema }) body: { keys: string[] }): Promise<PeriodStateDto> {
    return this.attendance.confirmAbsent(a, m, body.keys);
  }

  @Post('periods/:month/close')
  @HttpCode(200)
  @RequirePermission(P.hr.manage)
  close(@CurrentActor() a: Actor, @Param('month', month) m: string): Promise<PeriodStateDto> {
    return this.attendance.close(a, m);
  }

  @Get('settings')
  @RequirePermission(P.hr.view)
  getSettings(@CurrentActor() a: Actor): Promise<HrSettingsDto> {
    return this.settings.get(a.companyId);
  }

  @Patch('settings')
  @RequirePermission(P.hr.settings)
  patchSettings(@CurrentActor() a: Actor, @Body({ schema: hrSettingsPatchSchema }) body: HrSettingsPatch): Promise<HrSettingsDto> {
    return this.settings.patch(a, body);
  }

  @Patch('branches/:id')
  @RequirePermission(P.hr.settings)
  updateBranch(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: branchAttendanceSchema }) body: BranchAttendanceInput): Promise<HrBranchDto> {
    return this.settings.updateBranch(a, id, body);
  }

  @Get('devices')
  @RequirePermission(P.hr.attendance)
  devices(@CurrentActor() a: Actor): Promise<DeviceDto[]> {
    return this.machines.devices(a.companyId);
  }

  @Post('devices')
  @RequirePermission(P.hr.settings)
  createDevice(@CurrentActor() a: Actor, @Body({ schema: deviceInputSchema }) body: DeviceInput): Promise<DeviceDto & { token: string | null }> {
    return this.machines.createDevice(a, body);
  }

  @Post('devices/:id/token')
  @HttpCode(200)
  @RequirePermission(P.hr.settings)
  rotate(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<DeviceTokenDto> {
    return this.machines.rotateToken(a, id);
  }

  @Get('machine-pins')
  @RequirePermission(P.hr.attendance)
  pins(@CurrentActor() a: Actor): Promise<MachinePinDto[]> {
    return this.machines.pins(a.companyId);
  }

  @Put('machine-pins')
  @RequirePermission(P.hr.manage)
  mapPin(@CurrentActor() a: Actor, @Body({ schema: mapPinSchema }) body: MapPinInput): Promise<MachinePinDto> {
    return this.machines.mapPin(a, body);
  }

  @Post('machine-import')
  @HttpCode(200)
  @RequirePermission(P.hr.manage)
  importFile(@CurrentActor() a: Actor, @Body({ schema: machineImportSchema }) body: MachineImportInput): Promise<MachineIngestDto> {
    return this.machines.importFile(a, body);
  }

  /** Receiving API for attendance machines: the device token (`x-device-token`) is the credential. */
  @Post('machine/push')
  @Public()
  @HttpCode(200)
  push(@Headers('x-device-token') token: string | undefined, @Body({ schema: machinePushSchema }) body: MachinePushInput): Promise<MachineIngestDto> {
    return this.machines.push(token, body);
  }
}
