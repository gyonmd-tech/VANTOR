import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DomainError } from '@vantor/domain-kit';
import type { ProblemDetails } from '@vantor/contracts';

/** Thrown by the validation pipe; carries field-level errors. */
export class ValidationProblem extends HttpException {
  constructor(readonly errors: { path: string; message: string }[]) {
    super('Validation failed', HttpStatus.BAD_REQUEST);
  }
}

/** Map a domain error code to an HTTP status. Codes are stable; the mapping is by suffix convention. */
export function statusForDomainCode(code: string): number {
  if (code.endsWith('_NOT_FOUND')) return HttpStatus.NOT_FOUND;
  if (code.endsWith('_CONFLICT') || code.includes('_DUPLICATE_')) return HttpStatus.CONFLICT;
  if (code.endsWith('_FORBIDDEN')) return HttpStatus.FORBIDDEN;
  if (code.endsWith('_UNAUTHENTICATED')) return HttpStatus.UNAUTHORIZED;
  if (code.endsWith('_RATE_LIMITED')) return HttpStatus.TOO_MANY_REQUESTS;
  return HttpStatus.UNPROCESSABLE_ENTITY;
}

const TITLES: Record<number, string> = {
  400: 'Permintaan tidak valid',
  401: 'Belum login',
  403: 'Tidak punya akses',
  404: 'Data tidak ditemukan',
  409: 'Konflik data',
  422: 'Aturan bisnis dilanggar',
  429: 'Terlalu banyak percobaan',
  500: 'Kesalahan server',
};

/** Single error shape for the whole API: RFC 9457 Problem Details (docs/foundation/07 §3). */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const body = this.toProblem(exception);

    if (body.status >= 500) {
      this.logger.error({ err: exception, path: req.url }, 'Unhandled error');
    }
    res.status(body.status).type('application/problem+json').json(body);
  }

  private toProblem(e: unknown): ProblemDetails {
    if (e instanceof ValidationProblem) {
      return this.make(400, 'VALIDATION_FAILED', 'Periksa kembali isian Anda.', e.errors);
    }
    if (e instanceof DomainError) {
      return { ...this.make(statusForDomainCode(e.code), e.code, e.message), ...(e.details ? { meta: e.details } : {}) };
    }
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const r = e.getResponse();
      const code =
        typeof r === 'object' && r && 'code' in r ? String(r.code) : `HTTP_${status}`;
      const detail = typeof r === 'object' && r && 'message' in r ? String(r.message) : e.message;
      return this.make(status, code, detail);
    }
    return this.make(500, 'INTERNAL_ERROR', 'Terjadi kesalahan tak terduga. Coba lagi.');
  }

  private make(
    status: number,
    code: string,
    detail?: string,
    errors?: ProblemDetails['errors'],
  ): ProblemDetails {
    return {
      type: `https://vantor.local/problems/${code.toLowerCase().replaceAll('_', '-')}`,
      title: TITLES[status] ?? 'Error',
      status,
      code,
      ...(detail ? { detail } : {}),
      ...(errors ? { errors } : {}),
    };
  }
}
