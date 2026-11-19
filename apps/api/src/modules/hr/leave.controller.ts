import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  adjustLeaveSchema,
  dataChangeSchema,
  leaveLedgerQuerySchema,
  leaveRequestSchema,
  leaveTypeInputSchema,
  leaveTypeUpdateSchema,
  overtimeRequestSchema,
  P,
  recordLeaveSchema,
  type AdjustLeaveInput,
  type DataChangeInput,
  type HrRequestDto,
  type LeaveBalanceDto,
  type LeaveRequestInput,
  type LeaveTypeDto,
  type LeaveTypeInput,
  type LeaveTypeUpdateInput,
  type OvertimeRequestInput,
  type RecordLeaveInput,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { HrLeaveService } from './leave.service.js';
import { HrRequestsService } from './requests.service.js';
import { selfEmployee } from './self.js';

const uuid = { schema: z.uuid() };

/** HRD › Cuti & lembur (M10 B6): leave types, the ledger, HR adjustments and recorded leave. */
@Controller('hr')
export class HrLeaveController {
  constructor(
    private readonly leave: HrLeaveService,
    private readonly requests: HrRequestsService,
  ) {}

  @Get('leave-types')
  @RequirePermission(P.hr.view)
  types(@CurrentActor() a: Actor): Promise<LeaveTypeDto[]> {
    return this.leave.types(a.companyId);
  }

  @Post('leave-types')
  @RequirePermission(P.hr.settings)
  createType(@CurrentActor() a: Actor, @Body({ schema: leaveTypeInputSchema }) body: LeaveTypeInput): Promise<LeaveTypeDto> {
    return this.leave.createType(a, body);
  }

  @Patch('leave-types/:id')
  @RequirePermission(P.hr.settings)
  updateType(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: leaveTypeUpdateSchema }) body: LeaveTypeUpdateInput): Promise<LeaveTypeDto> {
    return this.leave.updateType(a, id, body);
  }

  @Get('leave/ledger')
  @RequirePermission(P.hr.view)
  ledger(@CurrentActor() a: Actor, @Query({ schema: leaveLedgerQuerySchema }) q: { employeeId: string; leaveTypeId?: string }): Promise<LeaveBalanceDto> {
    return this.leave.balance(a.companyId, q.employeeId, q.leaveTypeId);
  }

  @Post('leave/adjust')
  @HttpCode(200)
  @RequirePermission(P.hr.manage)
  adjust(@CurrentActor() a: Actor, @Body({ schema: adjustLeaveSchema }) body: AdjustLeaveInput): Promise<LeaveBalanceDto> {
    return this.leave.adjust(a, body);
  }

  @Post('leave/record')
  @RequirePermission(P.hr.decide)
  record(@CurrentActor() a: Actor, @Body({ schema: recordLeaveSchema }) body: RecordLeaveInput): Promise<HrRequestDto> {
    return this.requests.recordLeave(a, body);
  }

  @Post('requests/:id/remind')
  @HttpCode(204)
  @RequirePermission(P.hr.decide)
  async remind(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<void> {
    await this.requests.remind(a, id);
  }
}

/** Absensi (M10 B6): my leave balance and leave, overtime and data-change requests. */
@Controller('absensi')
export class AbsensiLeaveController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leave: HrLeaveService,
    private readonly requests: HrRequestsService,
  ) {}

  @Get('leave/balance')
  @RequirePermission(P.attendance.self)
  async balance(@CurrentActor() a: Actor, @Query({ schema: z.object({ leaveTypeId: z.uuid().optional() }) }) q: { leaveTypeId?: string }): Promise<LeaveBalanceDto> {
    const me = await selfEmployee(this.prisma, a);
    return this.leave.balance(a.companyId, me.id, q.leaveTypeId);
  }

  @Post('requests/leave')
  @RequirePermission(P.attendance.self)
  submitLeave(@CurrentActor() a: Actor, @Body({ schema: leaveRequestSchema }) body: LeaveRequestInput): Promise<HrRequestDto> {
    return this.requests.submitLeave(a, body);
  }

  @Post('requests/overtime')
  @RequirePermission(P.attendance.self)
  submitOvertime(@CurrentActor() a: Actor, @Body({ schema: overtimeRequestSchema }) body: OvertimeRequestInput): Promise<HrRequestDto> {
    return this.requests.submitOvertime(a, body);
  }

  @Post('requests/data')
  @RequirePermission(P.attendance.self)
  submitData(@CurrentActor() a: Actor, @Body({ schema: dataChangeSchema }) body: DataChangeInput): Promise<HrRequestDto> {
    return this.requests.submitDataChange(a, body);
  }
}
