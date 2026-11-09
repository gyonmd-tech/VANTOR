import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  changeOwnPasswordSchema,
  loginSchema,
  type ChangeOwnPasswordInput,
  type LoginInput,
  type MeResponse,
} from '@vantor/contracts';
import { AuthService } from '../application/auth.service.js';
import { CurrentActor, Public, type Actor, type RequestWithActor } from '../../../../platform/auth/actor.js';
import {
  CSRF_COOKIE,
  SESSION_COOKIE,
  SessionService,
} from '../../../../platform/auth/session.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Req() req: RequestWithActor,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ csrfToken: string; expiresAt: string }> {
    const s = await this.auth.login(body, {
      ip: req.ip ?? null,
      userAgent: req.header('user-agent') ?? null,
      requestId: String(req.id ?? ''),
    });
    res.cookie(SESSION_COOKIE, s.token, this.sessions.cookieOptions(s.expiresAt));
    // Readable by the web app, which echoes it in the x-csrf-token header (double-submit pattern).
    res.cookie(CSRF_COOKIE, s.csrfToken, { ...this.sessions.cookieOptions(s.expiresAt), httpOnly: false });
    return { csrfToken: s.csrfToken, expiresAt: s.expiresAt.toISOString() };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: RequestWithActor, @Res({ passthrough: true }) res: Response): Promise<void> {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string') await this.auth.logout(token);
    res.clearCookie(SESSION_COOKIE, this.sessions.cookieOptions());
    res.clearCookie(CSRF_COOKIE, { ...this.sessions.cookieOptions(), httpOnly: false });
  }

  @Post('change-password')
  @HttpCode(200)
  changePassword(
    @CurrentActor() actor: Actor,
    @Body({ schema: changeOwnPasswordSchema }) body: ChangeOwnPasswordInput,
  ): Promise<{ revokedSessions: number }> {
    return this.auth.changePassword(actor, body);
  }

  @Get('me')
  me(@CurrentActor() actor: Actor): MeResponse {
    return this.auth.toMe(actor);
  }
}
