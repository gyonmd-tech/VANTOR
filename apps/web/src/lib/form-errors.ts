import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api';

/** Show API errors on the matching field (Problem Details `errors[]`), else as a form-level message. */
export function applyApiError<T extends FieldValues>(e: unknown, setError: UseFormSetError<T>, setForm: (m: string) => void) {
  if (!(e instanceof ApiError)) return setForm('Tidak dapat terhubung ke server.');
  const fields = Object.entries(e.fieldErrors);
  for (const [path, message] of fields) setError(path as Path<T>, { message });
  if (fields.length === 0) setForm(e.message);
}
