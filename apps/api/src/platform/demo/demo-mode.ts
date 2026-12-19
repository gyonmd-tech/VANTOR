import type { NextFunction, Request, Response } from 'express';

/**
 * Public demo (DEMO_MODE=true, docs/portfolio/demo-online.md). Visitors sign in with shared demo
 * accounts and may try every business flow; the database is reset every night. What one visitor
 * could use to lock out or embarrass the next is closed: accounts, roles, passwords, settings,
 * modules, numbering, approval rules, imports, profile texts & pictures, and the AI provider.
 */
const BLOCKED: ReadonlyArray<{ methods: ReadonlySet<string>; path: RegExp }> = [
  { methods: new Set(['POST']), path: /^\/auth\/change-password$/ },
  { methods: new Set(['POST', 'PATCH', 'PUT', 'DELETE']), path: /^\/(users|roles)(\/|$)/ },
  { methods: new Set(['PUT', 'POST', 'PATCH', 'DELETE']), path: /^\/(settings|company-modules|document-formats)(\/|$)/ },
  { methods: new Set(['POST', 'PATCH', 'DELETE']), path: /^\/approval-rules(\/|$)/ },
  { methods: new Set(['POST']), path: /^\/data-hub\/imports(\/|$)/ },
  { methods: new Set(['POST', 'DELETE']), path: /^\/system\// },
  { methods: new Set(['PUT', 'POST', 'DELETE']), path: /^\/me\/(profile|pin|photo|banner|sessions)(\/|$)/ },
  { methods: new Set(['PUT', 'POST', 'DELETE']), path: /^\/assistant\/(settings|logs)(\/|$)/ },
];

export const DEMO_BLOCKED_CODE = 'DEMO_FORBIDDEN';

/** True when `method path` (path without the /api/v1 prefix) is closed in the public demo. */
export function isBlockedInDemo(method: string, path: string): boolean {
  const m = method.toUpperCase();
  return BLOCKED.some((b) => b.methods.has(m) && b.path.test(path));
}

/** Rejects closed endpoints with the API's Problem Details shape (403). */
export function demoGuardMiddleware(prefix = '/api/v1') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const url = req.path.startsWith(prefix) ? req.path.slice(prefix.length) || '/' : req.path;
    if (!isBlockedInDemo(req.method, url)) return next();
    res.status(403).type('application/problem+json').json({
      type: 'https://vantor.local/problems/demo-forbidden',
      title: 'Tidak punya akses',
      status: 403,
      code: DEMO_BLOCKED_CODE,
      detail: 'Fitur ini ditutup di demo publik. Data demo dikembalikan ke kondisi awal setiap malam.',
    });
  };
}

const DAY_MS = 86_400_000;
const WIB_MS = 7 * 3_600_000;

/** The demo business time: `today` (YYYY-MM-DD) at the current wall-clock time of day in Jakarta. */
export function demoNow(today: string, wall: Date = new Date()): Date {
  const start = Date.parse(`${today}T00:00:00+07:00`);
  const timeOfDay = (((wall.getTime() + WIB_MS) % DAY_MS) + DAY_MS) % DAY_MS;
  return new Date(start + timeOfDay);
}
