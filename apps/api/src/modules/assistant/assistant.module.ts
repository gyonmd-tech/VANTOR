import { Module } from '@nestjs/common';
import { AssistantAdminService } from './application/assistant-admin.service.js';
import { AssistantSettingsService } from './application/assistant-settings.service.js';
import { AssistantService, LLM_FACTORY, defaultLlmFactory } from './application/assistant.service.js';
import { AssistantController } from './http/assistant.controller.js';

/** Asisten AI (ADR-035): settings, the tool loop, limits and the log. Tools come from each module. */
@Module({
  controllers: [AssistantController],
  providers: [AssistantSettingsService, AssistantService, AssistantAdminService, { provide: LLM_FACTORY, useValue: defaultLlmFactory }],
  exports: [AssistantService, AssistantSettingsService],
})
export class AssistantModule {}
