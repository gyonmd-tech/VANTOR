import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

/** The authenticated caller, resolved once per request by AuthGuard. */
export type Actor = {
  userId: string;
  companyId: string;
  username: string;
  fullName: string;
  roles: string[];
  roleIds: string[];
  permissions: ReadonlySet<string>;
  branchIds: string[];
  /** Company modules switched off (ADR-037); their permissions are already removed. */
  modulesOff?: import('@vantor/contracts').ModuleId[];
  sessionId: string;
  requestId: string;
  ip: string | null;
};

export type RequestWithActor = Request & { actor?: Actor; id?: string | number };

export const IS_PUBLIC = 'vantor:isPublic';
/** Route needs no session (login, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const REQUIRED_PERMISSION = 'vantor:requiredPermission';
/** Route requires this permission key (`<module>.<resource>.<action>`). Checked by AuthGuard. */
export const RequirePermission = (key: string) => SetMetadata(REQUIRED_PERMISSION, key);

/** Injects the current Actor into a controller method. */
export const CurrentActor = createParamDecorator((_: unknown, ctx: ExecutionContext): Actor => {
  const req = ctx.switchToHttp().getRequest<RequestWithActor>();
  if (!req.actor) throw new Error('CurrentActor used on a public route');
  return req.actor;
});

/** Branch-scope check (docs/foundation/08 §1). A null branch means "company-wide". */
export function canAccessBranch(actor: Pick<Actor, 'branchIds'>, branchId: string | null): boolean {
  return branchId === null || actor.branchIds.includes(branchId);
}
