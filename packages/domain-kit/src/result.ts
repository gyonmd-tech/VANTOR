/**
 * Business rule violation. `code` is stable and machine-readable (e.g. `CORE_DUPLICATE_PRODUCT_CODE`)
 * and is returned to clients in the Problem Details body.
 */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export type Ok<T> = { ok: true; value: T };
export type Err<E = DomainError> = { ok: false; error: E };
export type Result<T, E = DomainError> = Ok<T> | Err<E>;

export const ok = <T>(value: T): Ok<T> => ({ ok: true, value });
export const err = <E = DomainError>(error: E): Err<E> => ({ ok: false, error });

/** Unwrap a Result or throw its error (use at the application layer boundary). */
export function unwrap<T>(r: Result<T, DomainError>): T {
  if (!r.ok) throw r.error;
  return r.value;
}
