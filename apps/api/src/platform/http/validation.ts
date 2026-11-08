import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ValidationProblem } from './problem-details.filter.js';

/**
 * Global pipe: any `@Body({ schema })`, `@Query({ schema })`, `@Param(name, { schema })` is validated
 * with the shared Zod contracts from @sinergi/contracts. Errors become Problem Details with field paths.
 */
export function createValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    transform: true,
    exceptionFactory: (issues) =>
      new ValidationProblem(
        issues.map((i) => ({
          path: (i.path ?? [])
            .map((p) => (typeof p === 'object' && p !== null && 'key' in p ? p.key : p))
            .map(String)
            .join('.'),
          message: i.message,
        })),
      ),
  });
}
