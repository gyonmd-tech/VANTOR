import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import { z } from 'zod';
import {
  aiSettingsSchema,
  askSchema,
  assistantLogQuerySchema,
  feedbackSchema,
  P,
  type AiSettingsInput,
  type AssistantStreamEvent,
} from '@vantor/contracts';
import type { Response } from 'express';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { AssistantAdminService } from '../application/assistant-admin.service.js';
import { AssistantService } from '../application/assistant.service.js';

const id = { schema: z.uuid('ID tidak valid') };

/** Asisten AI for every employee holding `assistant.chat.use` (spec A6). */
@Controller('assistant')
export class AssistantController {
  constructor(
    private readonly assistant: AssistantService,
    private readonly admin: AssistantAdminService,
  ) {}

  /**
   * Server-Sent Events: `conversation`, then a `step` per tool, then `answer` or `error`.
   * Errors before the first event (bad conversation id) are ordinary HTTP errors.
   */
  @Post('ask')
  @RequirePermission(P.assistant.use)
  async ask(@CurrentActor() a: Actor, @Body({ schema: askSchema }) dto: z.infer<typeof askSchema>, @Res() res: Response): Promise<void> {
    let started = false;
    const emit = (e: AssistantStreamEvent) => {
      if (!started) {
        started = true;
        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
      }
      res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    };
    try {
      await this.assistant.ask(a, dto, emit);
    } catch (e) {
      if (!started) throw e;
      emit({ type: 'error', code: 'PROVIDER', message: 'Terjadi kesalahan. Coba lagi.' });
    }
    res.end();
  }

  @Get('quota')
  @RequirePermission(P.assistant.use)
  quota(@CurrentActor() a: Actor) {
    return this.assistant.quota(a);
  }

  @Get('conversations')
  @RequirePermission(P.assistant.use)
  conversations(@CurrentActor() a: Actor) {
    return this.assistant.conversations(a);
  }

  @Get('conversations/:id')
  @RequirePermission(P.assistant.use)
  conversation(@CurrentActor() a: Actor, @Param('id', id) cid: string) {
    return this.assistant.conversationDetail(a, cid);
  }

  @Post('messages/:id/feedback')
  @HttpCode(200)
  @RequirePermission(P.assistant.use)
  feedback(@CurrentActor() a: Actor, @Param('id', id) mid: string, @Body({ schema: feedbackSchema }) dto: z.infer<typeof feedbackSchema>) {
    return this.assistant.feedback(a, mid, dto.value);
  }

  // ── Administrasi › Asisten AI ───────────────────────────────────────────────

  @Get('settings')
  @RequirePermission(P.assistant.settings)
  settings(@CurrentActor() a: Actor) {
    return this.admin.getSettings(a);
  }

  @Put('settings')
  @RequirePermission(P.assistant.settings)
  saveSettings(@CurrentActor() a: Actor, @Body({ schema: aiSettingsSchema }) dto: AiSettingsInput) {
    return this.admin.saveSettings(a, dto);
  }

  @Post('settings/test')
  @HttpCode(200)
  @RequirePermission(P.assistant.settings)
  test(@CurrentActor() a: Actor, @Body({ schema: aiSettingsSchema }) dto: AiSettingsInput) {
    return this.admin.test(a, dto);
  }

  @Get('usage')
  @RequirePermission(P.assistant.settings)
  usage(@CurrentActor() a: Actor) {
    return this.admin.usage(a);
  }

  @Get('logs')
  @RequirePermission(P.assistant.logs)
  logs(@CurrentActor() a: Actor, @Query({ schema: assistantLogQuerySchema }) q: z.infer<typeof assistantLogQuerySchema>) {
    return this.admin.logs(a, q);
  }

  @Get('logs/:id')
  @RequirePermission(P.assistant.logs)
  logDetail(@CurrentActor() a: Actor, @Param('id', id) cid: string) {
    return this.admin.logDetail(a, cid);
  }

  @Delete('logs/:id')
  @HttpCode(204)
  @RequirePermission(P.assistant.logs)
  async deleteLog(@CurrentActor() a: Actor, @Param('id', id) cid: string): Promise<void> {
    await this.admin.deleteLog(a, cid);
  }
}
