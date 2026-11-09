/** Pure document-number formatting (ADR-010). No I/O, so every token is unit-tested. */

export type ResetPeriod = 'MONTHLY' | 'YEARLY' | 'NEVER';

export const DEFAULT_PATTERN = '{TYPE}/{BRANCH}/{YYYY}/{MM}/{SEQ:5}';
/** branch_id used for documents that are not tied to a branch (NULL cannot be part of the PK). */
export const NO_BRANCH = '00000000-0000-0000-0000-000000000000';

/** Calendar parts in Asia/Jakarta, the business time zone (docs/foundation/05 §6). */
export function jakartaParts(date: Date): { yyyy: string; mm: string } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit' }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { yyyy: get('year'), mm: get('month') };
}

/** Which counter a document uses: one per month, per year, or forever. */
export function periodKey(reset: ResetPeriod, date: Date): string {
  const { yyyy, mm } = jakartaParts(date);
  if (reset === 'MONTHLY') return `${yyyy}${mm}`;
  if (reset === 'YEARLY') return yyyy;
  return 'ALL';
}

export function formatDocumentNumber(
  pattern: string,
  v: { type: string; branchCode: string | null; date: Date; seq: number },
): string {
  const { yyyy, mm } = jakartaParts(v.date);
  return pattern
    .replaceAll('{TYPE}', v.type)
    .replaceAll('{BRANCH}', v.branchCode ?? 'PST')
    .replaceAll('{YYYY}', yyyy)
    .replaceAll('{YY}', yyyy.slice(2))
    .replaceAll('{MM}', mm)
    .replace(/\{SEQ:(\d)\}/, (_, n: string) => {
      const width = Number(n);
      const s = String(v.seq);
      // Never truncate: if the counter outgrows the width the number just gets longer.
      return s.length >= width ? s : s.padStart(width, '0');
    });
}
