import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  createAccountSchema,
  customFieldInputSchema,
  departmentInputSchema,
  departmentUpdateSchema,
  employeeCreateSchema,
  employeeUpdateSchema,
  P,
  positionInputSchema,
  positionUpdateSchema,
  revealSchema,
  type AccessLogDto,
  type AccountCreatedDto,
  type CreateAccountInput,
  type CustomFieldDto,
  type CustomFieldInput,
  type DepartmentDto,
  type DepartmentInput,
  type EmployeeCreateInput,
  type EmployeeUpdateInput,
  type HrEmployeeRowDto,
  type HrOrgLookupsDto,
  type NikMatchDto,
  type PositionDto,
  type PositionInput,
  type RevealDto,
  type RevealInput,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../platform/auth/actor.js';
import { HrSensitiveService } from './sensitive.js';
import { HrOrgService } from './org.service.js';
import { HrEmployeesService } from './employees.service.js';

const uuid = { schema: z.uuid() };
const accessLogQuerySchema = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) });
const nikQuerySchema = z.object({ nik: z.string().regex(/^\d{16}$/, 'NIK KTP harus 16 angka') });
const archiveSchema = z.object({ archived: z.boolean() });

/** HRD API (M10 B2–B3). Every route is guarded by an hr.* permission, so it follows the module switch. */
@Controller('hr')
export class HrController {
  constructor(
    private readonly sensitive: HrSensitiveService,
    private readonly org: HrOrgService,
    private readonly employees: HrEmployeesService,
  ) {}

  @Get('lookups')
  @RequirePermission(P.hr.view)
  lookups(@CurrentActor() a: Actor): Promise<HrOrgLookupsDto> {
    return this.org.lookups(a);
  }

  @Post('departments')
  @RequirePermission(P.hr.manage)
  createDepartment(@CurrentActor() a: Actor, @Body({ schema: departmentInputSchema }) body: DepartmentInput): Promise<DepartmentDto> {
    return this.org.createDepartment(a, body);
  }

  @Patch('departments/:id')
  @RequirePermission(P.hr.manage)
  updateDepartment(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: departmentUpdateSchema }) body: Partial<DepartmentInput>): Promise<DepartmentDto> {
    return this.org.updateDepartment(a, id, body);
  }

  @Post('positions')
  @RequirePermission(P.hr.manage)
  createPosition(@CurrentActor() a: Actor, @Body({ schema: positionInputSchema }) body: PositionInput): Promise<PositionDto> {
    return this.org.createPosition(a, body);
  }

  @Patch('positions/:id')
  @RequirePermission(P.hr.manage)
  updatePosition(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: positionUpdateSchema }) body: Partial<PositionInput>): Promise<PositionDto> {
    return this.org.updatePosition(a, id, body);
  }

  @Post('custom-fields')
  @RequirePermission(P.hr.settings)
  createCustomField(@CurrentActor() a: Actor, @Body({ schema: customFieldInputSchema }) body: CustomFieldInput): Promise<CustomFieldDto> {
    return this.org.createCustomField(a, body);
  }

  @Patch('custom-fields/:id')
  @RequirePermission(P.hr.settings)
  archiveCustomField(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: archiveSchema }) body: { archived: boolean }): Promise<CustomFieldDto> {
    return this.org.archiveCustomField(a, id, body.archived);
  }

  @Get('employees')
  @RequirePermission(P.hr.view)
  list(@CurrentActor() a: Actor): Promise<HrEmployeeRowDto[]> {
    return this.employees.list(a);
  }

  @Get('employees/by-nik')
  @RequirePermission(P.hr.view)
  byNik(@CurrentActor() a: Actor, @Query({ schema: nikQuerySchema }) q: { nik: string }): Promise<NikMatchDto | null> {
    return this.employees.findByNik(a, q.nik);
  }

  @Get('employees/:id')
  @RequirePermission(P.hr.view)
  get(@CurrentActor() a: Actor, @Param('id', uuid) id: string): Promise<HrEmployeeRowDto> {
    return this.employees.get(a, id);
  }

  @Post('employees')
  @RequirePermission(P.hr.manage)
  create(@CurrentActor() a: Actor, @Body({ schema: employeeCreateSchema }) body: EmployeeCreateInput): Promise<HrEmployeeRowDto> {
    return this.employees.create(a, body);
  }

  @Patch('employees/:id')
  @RequirePermission(P.hr.manage)
  update(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: employeeUpdateSchema }) body: EmployeeUpdateInput): Promise<HrEmployeeRowDto> {
    return this.employees.update(a, id, body);
  }

  @Post('employees/:id/account')
  @RequirePermission(P.hr.manage)
  createAccount(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: createAccountSchema }) body: CreateAccountInput): Promise<AccountCreatedDto> {
    return this.employees.createAccount(a, id, body);
  }

  @Post('employees/:id/reveal')
  @RequirePermission(P.hr.view)
  reveal(@CurrentActor() a: Actor, @Param('id', uuid) id: string, @Body({ schema: revealSchema }) body: RevealInput): Promise<RevealDto> {
    return this.sensitive.reveal(a, id, body);
  }

  @Get('access-log')
  @RequirePermission(P.hr.audit)
  accessLog(@CurrentActor() a: Actor, @Query({ schema: accessLogQuerySchema }) q: { days: number }): Promise<AccessLogDto[]> {
    return this.sensitive.accessLog(a, q);
  }
}
