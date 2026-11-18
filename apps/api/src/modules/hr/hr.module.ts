import { Module } from '@nestjs/common';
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

export { HR_PERMISSIONS } from './permissions.js';
export { HrCrypto, HrSensitiveService, type SensitivePlain } from './sensitive.js';
export { HrEmployeesService } from './employees.service.js';

/** HRD (M10, ADR-038 · ADR-040): organisation, employees, sensitive data, Data Hub import; schedule & Absensi requests (B4). */
@Module({
  controllers: [HrController, HrScheduleController, AbsensiController],
  providers: [HrCrypto, HrSensitiveService, HrRoleSyncService, HrOrgService, HrEmployeesService, HrEmployeesImporter, HrScheduleService, HrRequestsService],
  exports: [HrCrypto, HrSensitiveService, HrEmployeesService],
})
export class HrModule {}
