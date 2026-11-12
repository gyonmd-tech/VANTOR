import type { ProblemDetails } from '@vantor/contracts';

/** Error thrown for any non-2xx API response; carries the Problem Details body. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: ProblemDetails,
  ) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
  }

  /** Field errors keyed by path, for react-hook-form `setError`. */
  get fieldErrors(): Record<string, string> {
    return Object.fromEntries((this.problem.errors ?? []).map((e) => [e.path, e.message]));
  }
}

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

type Options = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; query?: Record<string, unknown>; headers?: Record<string, string> };

/**
 * Thin fetch wrapper for the NestJS API (proxied at /api by next.config rewrites).
 * Sends the CSRF token on mutations (double-submit cookie, docs/foundation/08 §3).
 */
export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const qs = opts.query
    ? '?' +
      new URLSearchParams(
        Object.entries(opts.query)
          .filter(([, v]) => v !== undefined && v !== '' && v !== null)
          .map(([k, v]) => [k, String(v)]),
      ).toString()
    : '';
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') {
    const csrf = readCookie('csrf');
    if (csrf) headers['x-csrf-token'] = decodeURIComponent(csrf);
  }

  const res = await fetch(`/api/v1${path}${qs}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });

  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const problem =
      data && typeof data === 'object' && 'code' in data
        ? (data as ProblemDetails)
        : { type: 'about:blank', title: 'Error', status: res.status, code: `HTTP_${res.status}` };
    throw new ApiError(res.status, problem);
  }
  return data as T;
}

/** multipart/form-data upload (Data Hub). Same error handling and CSRF header as `api`. */
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const csrf = readCookie('csrf');
  if (csrf) headers['x-csrf-token'] = decodeURIComponent(csrf);
  const res = await fetch(`/api/v1${path}`, { method: 'POST', headers, credentials: 'same-origin', body: form });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const problem =
      data && typeof data === 'object' && 'code' in data
        ? (data as ProblemDetails)
        : { type: 'about:blank', title: 'Error', status: res.status, code: `HTTP_${res.status}`, detail: res.status === 413 ? 'File terlalu besar (maks. 5 MB).' : undefined };
    throw new ApiError(res.status, problem);
  }
  return data as T;
}
