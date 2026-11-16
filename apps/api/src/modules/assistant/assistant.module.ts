import { Module } from '@nestjs/common';
import { AssistantSettingsService } from './application/assistant-settings.service.js';
import { AssistantService, LLM_FACTORY, defaultLlmFactory } from './application/assistant.service.js';

/** Asisten AI (ADR-035): settings, the tool loop, limits and the log. Tools come from each module. */
@Module({
  providers: [AssistantSettingsService, AssistantService, { provide: LLM_FACTORY, useValue: defaultLlmFactory }],
  exports: [AssistantService, AssistantSettingsService],
})
export class AssistantModule {}
