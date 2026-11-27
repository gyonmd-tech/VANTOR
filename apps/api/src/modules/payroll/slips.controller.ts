import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { P, slipOpenSchema, slipPinSetSchema, type MySlipDetailDto, type MySlipsDto, type SlipOpenInput, type SlipPinSetInput } from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { PayrollSlipsService } from './slips.service.js';

const uuid = { schema: z.uuid() };

/** Absensi › Slip gaji: the signed-in employee's own payslips (M11 C6). */
@Controller('absensi/slips')
export class AbsensiSlipsController {
  constructor(private readonly slips: PayrollSlipsService) {}

  @Get()
  @RequirePermission(P.attendance.self)
  list(@CurrentActor() a: Actor): Promise<MySlipsDto> {
    return this.slips.list(a);
  }

  @Put('pin')
  @HttpCode(204)
  @RequirePermission(P.attendance.self)
  setPin(@CurrentActor() a: Actor, @Body({ schema: slipPinSetSchema }) body: SlipPinSetInput): Promise<void> {
    return this.slips.setPin(a, body);
  }

  @Post(':runId/open')
  @HttpCode(200)
  @RequirePermission(P.attendance.self)
  open(@CurrentActor() a: Actor, @Param('runId', uuid) runId: string, @Body({ schema: slipOpenSchema }) body: SlipOpenInput): Promise<MySlipDetailDto> {
    return this.slips.open(a, runId, body.pin);
  }
}

/** HR resets an employee's forgotten slip PIN. */
@Controller('payroll/slip-pins')
export class PayrollSlipPinsController {
  constructor(private readonly slips: PayrollSlipsService) {}

  @Delete(':employeeId')
  @HttpCode(204)
  @RequirePermission(P.payroll.settings)
  reset(@CurrentActor() a: Actor, @Param('employeeId', uuid) employeeId: string): Promise<void> {
    return this.slips.resetPin(a, employeeId);
  }
}
