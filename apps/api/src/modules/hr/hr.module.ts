import { Global, Module } from '@nestjs/common';
import { HrController } from './hr.controller.js';
import { HrCrypto, HrSensitiveService } from './sensitive.js';
import { HrRoleSyncService } from './roles.js';
import { HrOrgService } from './org.service.js';
import { HrEmployeesService } from './employees.service.js';
import { HrEmployeesImporter } from './employees.importer.js';
import { HrScheduleService } from './schedule.service.js';
import { HrRequestsService } from './requests.service.js';
import { HrScheduleController } from './schedule.controller.js';
import { AbsensiController } from './absensi.controller.js';
import { HrSettingsService } from './settings.service.js';
import { HrAttendanceService } from './attendance.service.js';
import { HrMachinesService } from './machines.service.js';
import { HrAttendanceController } from './attendance.controller.js';
import { HrLeaveService } from './leave.service.js';
import { HrOfficeFacade } from './public/office.facade.js';
import { HrPayrollFacade } from './public/payroll.facade.js';
import { HrAssistantTools } from './hr.tools.js';
import { AbsensiLeaveController, HrLeaveController } from './leave.controller.js';

export { HR_PERMISSIONS } from './permissions.js';
export { HrCrypto, HrSensitiveService, type SensitivePlain } from './sensitive.js';
export { HrEmployeesService } from './employees.service.js';

/** HRD (M10, ADR-038 · ADR-040): organisation, employees, sensitive data, Data Hub import; schedule & Absensi requests (B4); attendance, machines, periods (B5); leave, overtime, data changes (B6). Global like the other business modules: other modules use only hr/public (HrOfficeFacade). */
@Global()
@Module({
  controllers: [HrController, HrScheduleController, AbsensiController, HrAttendanceController, HrLeaveController, AbsensiLeaveController],
  providers: [HrCrypto, HrSensitiveService, HrRoleSyncService, HrOrgService, HrEmployeesService, HrEmployeesImporter, HrScheduleService, HrRequestsService, HrSettingsService, HrAttendanceService, HrMachinesService, HrLeaveService, HrOfficeFacade, HrPayrollFacade, HrAssistantTools],
  exports: [HrCrypto, HrSensitiveService, HrEmployeesService, HrOfficeFacade, HrPayrollFacade],
})
export class HrModule {}
