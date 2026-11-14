import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DomainError } from '@vantor/domain-kit';
import { IS_PUBLIC, REQUIRED_PERMISSION, type RequestWithActor } from './actor.js';
import { CSRF_HEADER, SESSION_COOKIE, SessionService } from './session.service.js';
import { applySimDate, simDateRequested } from '../clock/sim-clock.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Global guard: session → CSRF (mutations) → permission. UI hiding is never security;
 * every route is protected here unless marked @Public (docs/foundation/08).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const req = ctx.switchToHttp().getRequest<RequestWithActor>();
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) {
      // ADR-030: device-authenticated routes (offline pack, sync) may carry the simulator's session
      // so the register's prices are those valid on the simulated day. Nothing else changes.
      if (simDateRequested() && typeof req.cookies?.[SESSION_COOKIE] === 'string') {
        const a = await this.sessions.resolve(req.cookies[SESSION_COOKIE] as string, { requestId: String(req.id ?? ''), ip: req.ip ?? null });
        if (a) applySimDate(a.permissions);
      }
      return true;
    }

    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || !token) {
      throw new DomainError('AUTH_UNAUTHENTICATED', 'Silakan login terlebih dahulu.');
    }
    const actor = await this.sessions.resolve(token, {
      requestId: String(req.id ?? ''),
      ip: req.ip ?? null,
    });
    if (!actor) throw new DomainError('AUTH_UNAUTHENTICATED', 'Sesi berakhir. Silakan login lagi.');

    if (!SAFE_METHODS.has(req.method) && req.header(CSRF_HEADER) !== actor.csrfToken) {
      throw new DomainError('AUTH_CSRF_FORBIDDEN', 'Token keamanan tidak valid. Muat ulang halaman.');
    }

    const { csrfToken: _csrf, ...rest } = actor;
    req.actor = rest;
    applySimDate(rest.permissions);

    const required = this.reflector.getAllAndOverride<string | undefined>(REQUIRED_PERMISSION, targets);
    if (required && !rest.permissions.has(required)) {
      throw new DomainError('AUTH_PERMISSION_FORBIDDEN', `Anda tidak punya izin: ${required}`);
    }
    return true;
  }
}
